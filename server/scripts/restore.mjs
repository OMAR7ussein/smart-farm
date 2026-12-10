// Restores a backup made by scripts/backup.mjs.
//
//   node scripts/restore.mjs <backup folder> --yes
//        [--database-url postgresql://…]   default: DATABASE_URL
//        [--uploads-dir <folder>]          default: UPLOADS_DIR
//
// REPLACES the database's tables and data with the backup's (pg_restore
// --clean), then unpacks the uploads over the uploads folder. Stop the server
// first (docker compose stop server) so nothing writes meanwhile.
import 'dotenv/config'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pgBin, pgConnection, run, slashes } from './backup.mjs'

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const option = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const folder = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
if (!folder) {
  console.error('Usage: node scripts/restore.mjs <backup folder> --yes [--database-url URL] [--uploads-dir DIR]')
  process.exit(1)
}
const dir = path.resolve(folder)
const dump = path.join(dir, 'db.dump')
const uploads = path.join(dir, 'uploads.tar.gz')
for (const f of [dump, uploads]) {
  if (!(await fs.stat(f).catch(() => null))) {
    console.error(`Missing ${f}`)
    process.exit(1)
  }
}
const url = option('--database-url') ?? process.env.DATABASE_URL
const uploadsDir = path.resolve(serverDir, option('--uploads-dir') ?? process.env.UPLOADS_DIR ?? 'uploads')
const db = pgConnection(url)
const dbName = db.args[db.args.indexOf('--dbname') + 1]

if (!args.includes('--yes')) {
  console.error(`This replaces database "${dbName}" and the files in ${uploadsDir} with the backup ${dir}.\nRun again with --yes to go ahead.`)
  process.exit(1)
}

console.log(`Restoring database "${dbName}"…`)
// --single-transaction: all or nothing. --no-owner: the backup works on any account.
await run(pgBin('pg_restore'), ['--clean', '--if-exists', '--no-owner', '--single-transaction', ...db.args, dump], { env: db.env })
console.log(`Restoring files into ${uploadsDir}…`)
await fs.mkdir(uploadsDir, { recursive: true })
// Archive name relative to cwd: some tar builds read "C:\…" as a remote host.
await run('tar', ['-xzf', 'uploads.tar.gz', '-C', slashes(uploadsDir)], { cwd: dir })
console.log('Done.')
