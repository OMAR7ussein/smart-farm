import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '../src/db.js'
import { resetDb } from './helpers.js'

const exec = promisify(execFile)
const serverDir = path.resolve(import.meta.dirname, '..')

/** Runs prisma/seed.js on the test database (vitest already points DATABASE_URL there). */
function seed(extra) {
  return exec(process.execPath, ['prisma/seed.js'], {
    cwd: serverDir,
    env: { ...process.env, SEED_OWNER_EMAIL: 'owner@seed.test', SEED_OWNER_NAME: 'Owner', SEED_OWNER_PASSWORD: 'owner-password-123', SEED_DEMO_PASSWORD: 'demo-password-123', SEED_DEVICE_ID: 'dev-001', SEED_DEVICE_SECRET: 'device-secret-123', ...extra },
  })
}

describe('seed', () => {
  beforeEach(resetDb)

  it('production (SEED_DEMO=false) starts empty: the Owner and nothing else', async () => {
    await seed({ SEED_DEMO: 'false' })
    const users = await prisma.user.findMany()
    expect(users.map((u) => [u.email, u.role])).toEqual([['owner@seed.test', 'OWNER']])
    expect(await prisma.farm.count()).toBe(0)
    expect(await prisma.plot.count()).toBe(0)
    expect(await prisma.controller.count()).toBe(0)
    expect(await prisma.device.count()).toBe(0)
    expect(await prisma.subscription.count()).toBe(0)
    expect(await prisma.payment.count()).toBe(0)

    // Running it again changes nothing.
    await seed({ SEED_DEMO: 'false' })
    expect(await prisma.user.count()).toBe(1)
  }, 60_000)

  it('SEED_DEMO=true adds the demo farm and its accounts', async () => {
    await seed({ SEED_DEMO: 'true' })
    expect(await prisma.farm.count()).toBe(1)
    expect(await prisma.plot.count()).toBe(6)
    expect(await prisma.user.count({ where: { role: { not: 'OWNER' } } })).toBeGreaterThan(0)
  }, 60_000)
})
