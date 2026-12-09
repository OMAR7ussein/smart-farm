import request from 'supertest'
import { createApp } from '../src/app.js'
import { prisma } from '../src/db.js'
import { hashPassword } from '../src/auth/passwords.js'
import { testOutbox } from '../src/services/mailer.js'
import { deviceOutbox } from '../src/services/deviceLink.js'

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
  deviceOutbox.length = 0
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

/** A controller linked to the farm; ONLINE unless told otherwise. */
export async function createController(farmId, extra = {}) {
  counter += 1
  return prisma.controller.create({
    data: { deviceId: `dev-${counter}`, secretHash: 'x', farmId, status: 'ONLINE', ...extra },
  })
}

/** supertest helpers bound to a token: as.get(url), as.post(url, body) … */
export function asUser(app, token) {
  const auth = (r) => r.set('Authorization', `Bearer ${token}`)
  return {
    get: (url) => auth(request(app).get(url)),
    post: (url, body) => auth(request(app).post(url)).send(body),
    put: (url, body) => auth(request(app).put(url)).send(body),
    patch: (url, body) => auth(request(app).patch(url)).send(body),
    delete: (url) => auth(request(app).delete(url)),
  }
}

/** Last message published to an MQTT topic (in tests). */
export function lastPublished(topic) {
  return [...deviceOutbox].reverse().find((m) => m.topic === topic)
}

export { deviceOutbox, prisma, request, testOutbox }
