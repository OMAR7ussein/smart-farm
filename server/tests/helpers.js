import request from 'supertest'
import { createApp } from '../src/app.js'
import { prisma } from '../src/db.js'
import { hashPassword } from '../src/auth/passwords.js'
import { testOutbox } from '../src/services/mailer.js'

export const PASSWORD = 'correct-horse-battery'

export function newApp() {
  return createApp()
}

/** Empties every table (fast; keeps the schema). Only ever runs on a *_test database. */
export async function resetDb() {
  const [{ db }] = await prisma.$queryRaw`SELECT current_database() AS db`
  if (!db.endsWith('_test')) throw new Error(`Refusing to wipe database "${db}" — tests must use a *_test database.`)
  const tables = await prisma.$queryRaw`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ')
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`)
  testOutbox.length = 0
}

let counter = 0
export async function createFarm(name = 'Farm') {
  counter += 1
  return prisma.farm.create({
    data: {
      name: `${name} ${counter}`,
      plots: {
        create: [1, 2, 3].map((channel) => ({ channel, name: `Plot ${channel}`, crop: 'Tomatoes' })),
      },
    },
    include: { plots: { orderBy: { channel: 'asc' } } },
  })
}

export async function createUser(role, extra = {}) {
  counter += 1
  const { plotAccess, ...rest } = extra
  return prisma.user.create({
    data: {
      email: `${role.toLowerCase()}${counter}@test.local`,
      name: `${role} ${counter}`,
      role,
      passwordHash: await hashPassword(PASSWORD),
      ...rest,
      ...(plotAccess && { plotAccess: { create: plotAccess } }),
    },
  })
}

/** Logs in and returns { token, cookie, user } for use with supertest. */
export async function login(app, email, password = PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password })
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`)
  return { token: res.body.accessToken, cookie: res.headers['set-cookie'], user: res.body.user }
}

/** Pulls the token out of the last email sent to `to`. */
export function tokenFromLastEmail(to) {
  const mail = [...testOutbox].reverse().find((m) => m.to === to)
  if (!mail) throw new Error(`no email sent to ${to}`)
  return decodeURIComponent(/token=([^\s"&]+)/.exec(mail.text)[1])
}

export { prisma, request, testOutbox }
