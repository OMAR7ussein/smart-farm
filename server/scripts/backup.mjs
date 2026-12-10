// Backup of the database and the uploaded files (payment screenshots).
//
//   node scripts/backup.mjs            → one backup now
//   node scripts/backup.mjs --daily    → stays running, one backup every day at BACKUP_TIME (Cairo)
//
// Each backup is a folder BACKUP_DIR/<YYYY-MM-DD_HHmm>/ with
//   db.dump        pg_dump custom format (restore with scripts/restore.mjs)
//   uploads.tar.gz the uploads folder
// Local copies older than BACKUP_KEEP_DAYS are deleted. If BACKUP_RCLONE_REMOTE
// is set (an rclone "crypt" remote over Google Drive, see DEPLOY.md), the folder
// is then uploaded there — encrypted by rclone before it leaves the server — and
// copies older than BACKUP_REMOTE_KEEP_DAYS are deleted there.
// Any failure is logged and emailed to the Owner.
import 'dotenv/config'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { config } from '../src/config.js'
import { prisma } from '../src/db.js'
import { logger } from '../src/logger.js'
import { sendBackupFailedEmail } from '../src/services/emails.js'
import { addDays, localDate, localTime, zonedToUtc } from '../src/services/time.js'

const TZ = 'Africa/Cairo'
const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const env = z
  .object({
    BACKUP_DIR: z.string().default('backups'),
    BACKUP_KEEP_DAYS: z.coerce.number().int().min(1).max(365).default(14),
    BACKUP_TIME: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:mm').default('03:00'),
    // e.g. "gdrive-crypt:" — empty = local backups only.
    BACKUP_RCLONE_REMOTE: z.string().default(''),
    BACKUP_REMOTE_KEEP_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
    // Folder of pg_dump / pg_restore when they are not on PATH (e.g. on Windows).
    PG_BIN_DIR: z.string().default(''),
  })
  .parse(process.env)

const backupDir = path.resolve(serverDir, env.BACKUP_DIR)
const uploadsDir = path.resolve(serverDir, config.UPLOADS_DIR)
export const pgBin = (name) => (env.PG_BIN_DIR ? path.join(env.PG_BIN_DIR, name) : name)
/** Forward slashes for tar (Windows paths with backslashes confuse some builds; Linux paths are unchanged). */
export const slashes = (p) => p.split(path.sep).join('/')

/** Runs a program; resolves with its output, rejects with its error text. The password goes in the environment, never in the arguments. */
export function run(cmd, args, { env: extra = {}, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', (e) => reject(new Error(`${cmd}: ${e.message}`)))
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exited with ${code}: ${err.trim().slice(-400)}`))))
  })
}

/** pg_dump / pg_restore arguments for a postgresql:// URL, with the password apart. */
export function pgConnection(url) {
  const u = new URL(url)
  return {
    args: ['--host', u.hostname, '--port', u.port || '5432', '--username', decodeURIComponent(u.username), '--dbname', decodeURIComponent(u.pathname.slice(1))],
    env: { PGPASSWORD: decodeURIComponent(u.password) },
  }
}

class StepError extends Error {
  constructor(step, cause) {
    super(cause.message)
    this.step = step
  }
}
async function step(name, fn) {
  try {
    return await fn()
  } catch (err) {
    throw new StepError(name, err)
  }
}

export async function runBackup(now = new Date()) {
  const stamp = `${localDate(now, TZ)}_${localTime(now, TZ).replace(':', '')}`
  const dir = path.join(backupDir, stamp)
  const log = logger.child({ backup: stamp })
  try {
    await fs.mkdir(dir, { recursive: true })
    const db = pgConnection(process.env.DATABASE_URL)
    await step('database', () => run(pgBin('pg_dump'), ['--format=custom', '--no-owner', '--file', path.join(dir, 'db.dump'), ...db.args], { env: db.env }))
    await step('uploads', async () => {
      await fs.mkdir(uploadsDir, { recursive: true })
      // Archive name relative to cwd: some tar builds read "C:\..." as a remote host.
      await run('tar', ['-czf', 'uploads.tar.gz', '-C', slashes(uploadsDir), '.'], { cwd: dir })
    })
    const size = (await fs.stat(path.join(dir, 'db.dump'))).size + (await fs.stat(path.join(dir, 'uploads.tar.gz'))).size
    log.info({ dir, bytes: size }, 'Backup written')

    const removed = await pruneLocal(now)
    if (removed.length) log.info({ removed }, 'Old local backups deleted')

    if (env.BACKUP_RCLONE_REMOTE) {
      const remote = env.BACKUP_RCLONE_REMOTE
      await step('upload', () => run('rclone', ['copy', dir, `${remote}${stamp}`]))
      // Verify: every file arrived with the same size.
      await step('upload', () => run('rclone', ['check', '--size-only', '--one-way', dir, `${remote}${stamp}`]))
      log.info({ remote: `${remote}${stamp}` }, 'Encrypted copy uploaded')
      await step('cleanup', async () => {
        await run('rclone', ['delete', remote, '--min-age', `${env.BACKUP_REMOTE_KEEP_DAYS}d`])
        await run('rclone', ['rmdirs', remote, '--leave-root'])
      })
    }
    return { ok: true, dir }
  } catch (err) {
    const stepName = err.step ?? 'database'
    log.error({ err, step: stepName }, 'Backup failed')
    await notifyOwners(stepName, err.message, now).catch((e) => log.error({ err: e }, 'Could not email the Owner about the failed backup'))
    return { ok: false, step: stepName, error: err.message, dir }
  }
}

/** Deletes local backup folders older than BACKUP_KEEP_DAYS (by their name, which is the Cairo date). */
async function pruneLocal(now) {
  const oldest = addDays(localDate(now, TZ), -env.BACKUP_KEEP_DAYS)
  const removed = []
  for (const name of await fs.readdir(backupDir).catch(() => [])) {
    if (/^\d{4}-\d{2}-\d{2}_\d{4}$/.test(name) && name.slice(0, 10) < oldest) {
      await fs.rm(path.join(backupDir, name), { recursive: true, force: true })
      removed.push(name)
    }
  }
  return removed
}

async function notifyOwners(stepName, message, now) {
  const owners = await prisma.user.findMany({ where: { role: 'OWNER', active: true } })
  for (const owner of owners) await sendBackupFailedEmail(owner, stepName, message, now)
}

/** Next BACKUP_TIME in Cairo after `now`. */
export function nextRun(now = new Date()) {
  const today = localDate(now, TZ)
  const at = zonedToUtc(today, env.BACKUP_TIME, TZ)
  return at > now ? at : zonedToUtc(addDays(today, 1), env.BACKUP_TIME, TZ)
}

async function daily() {
  logger.info({ at: env.BACKUP_TIME, tz: TZ, dir: backupDir, remote: env.BACKUP_RCLONE_REMOTE || null }, 'Daily backups started')
  for (;;) {
    const at = nextRun()
    logger.info({ next: at.toISOString() }, 'Next backup')
    // setTimeout tops out at ~24.8 days; one day is far below that.
    await new Promise((r) => setTimeout(r, at - Date.now()))
    await runBackup()
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--daily')) {
    await daily()
  } else {
    const result = await runBackup()
    await prisma.$disconnect()
    process.exitCode = result.ok ? 0 : 1
  }
}
