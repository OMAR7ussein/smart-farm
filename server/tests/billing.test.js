import { existsSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  asUser,
  createController,
  createFarm,
  createUser,
  login,
  newApp,
  prisma,
  request,
  resetDb,
  testOutbox,
} from './helpers.js'
import { addMonth, computeStatus, paymentPeriod } from '../src/services/subscriptions.js'
import { sniffImage, screenshotPath } from '../src/services/uploads.js'
import { toCsv } from '../src/services/exports.js'
import { zonedParts } from '../src/services/time.js'
import { runSubscriptionReminders, runWeeklyReports, weeklyReportDue } from '../src/jobs.js'

// Step 3b: subscriptions (status, read-only gate, payments + screenshots,
// discounts, settings, income report), report exports and the email jobs.

const DAY = 24 * 60 * 60 * 1000
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)])
// supertest: collect binary downloads (xlsx) into a Buffer.
const binary = (res, cb) => {
  const chunks = []
  res.on('data', (c) => chunks.push(c))
  res.on('end', () => cb(null, Buffer.concat(chunks)))
}
const settings = { trialDays: 7, noticeDays: 5, graceDays: 2, reviewHoldHours: 48 }

describe('subscription rules (unit)', () => {
  const now = new Date('2026-12-20T12:00:00Z')
  const sub = (freeUntil, paidUntil = null) => ({ freeUntil: freeUntil && new Date(freeUntil), paidUntil: paidUntil && new Date(paidUntil) })

  it('trial → expiring → grace → expired (read-only)', () => {
    expect(computeStatus(sub('2027-01-10T00:00:00Z'), settings, null, now).state).toBe('TRIAL')
    expect(computeStatus(sub('2026-12-23T00:00:00Z'), settings, null, now).state).toBe('EXPIRING')
    const grace = computeStatus(sub('2026-12-19T00:00:00Z'), settings, null, now)
    expect(grace).toMatchObject({ state: 'GRACE', readOnly: false })
    expect(computeStatus(sub('2026-12-17T00:00:00Z'), settings, null, now)).toMatchObject({ state: 'EXPIRED', readOnly: true })
    expect(computeStatus(sub('2026-01-01T00:00:00Z', '2027-02-01T00:00:00Z'), settings, null, now).state).toBe('ACTIVE')
  })

  it('a pending screenshot holds read-only off for 48 hours only', () => {
    const expired = sub('2026-12-01T00:00:00Z')
    expect(computeStatus(expired, settings, new Date(now - 47 * 3600 * 1000), now)).toMatchObject({ state: 'EXPIRED', readOnly: false })
    expect(computeStatus(expired, settings, new Date(now - 49 * 3600 * 1000), now).readOnly).toBe(true)
  })

  it('paying before the end adds a month to it; paying after counts from the payment', () => {
    const active = sub('2026-12-01T00:00:00Z', '2026-12-25T00:00:00Z')
    expect(paymentPeriod(active, now)).toEqual({ periodStart: new Date('2026-12-25T00:00:00Z'), periodEnd: new Date('2027-01-25T00:00:00Z') })
    const ended = sub('2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z')
    expect(paymentPeriod(ended, now).periodStart).toEqual(now)
    expect(addMonth(new Date('2027-01-31T10:00:00Z')).toISOString()).toBe('2027-02-28T10:00:00.000Z')
  })

  it('file type comes from the content, not the name', () => {
    expect(sniffImage(PNG)).toEqual({ mime: 'image/png', ext: 'png' })
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toEqual({ mime: 'image/jpeg', ext: 'jpg' })
    expect(sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toEqual({ mime: 'image/webp', ext: 'webp' })
    expect(sniffImage(Buffer.from('<svg onload=alert(1)>'))).toBeNull()
    expect(sniffImage(Buffer.from('GIF89a'))).toBeNull()
    expect(() => screenshotPath('../../.env')).toThrow()
  })

  it('CSV: Excel-safe UTF-8 and no formula injection', () => {
    const csv = toCsv(['الحوض', 'n'], [['=HYPERLINK("http://x")', 1], ['a,"b"', -2]])
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`)
    expect(csv).toContain('"a,""b"""')
    expect(csv).toContain(',-2') // numbers stay numbers
  })
})

let app, farm, plot, owner, admin, adminBilling, client, client2, member, as

async function expire(c) {
  // Trial ended 10 days ago, never paid.
  await prisma.subscription.upsert({
    where: { clientId: c.id },
    create: { clientId: c.id, freeUntil: new Date(Date.now() - 10 * DAY) },
    update: { freeUntil: new Date(Date.now() - 10 * DAY), paidUntil: null },
  })
}

function sendPayment(token, fields = {}, file = PNG, name = 'pay.png') {
  const r = request(app).post('/api/subscription/payments').set('Authorization', `Bearer ${token}`)
  const body = { method: 'INSTAPAY', amount: '150', ...fields }
  for (const [k, v] of Object.entries(body)) r.field(k, v)
  return file ? r.attach('screenshot', file, name) : r
}

const tokens = {}

beforeEach(async () => {
  await resetDb()
  app = newApp()
  farm = await createFarm('A')
  plot = farm.plots[0]
  await createController(farm.id)
  const farm2 = await createFarm('B')
  owner = await createUser('OWNER')
  admin = await createUser('ADMIN')
  adminBilling = await createUser('ADMIN', { canManageSubscriptions: true })
  client = await createUser('CLIENT', { farmId: farm.id })
  client2 = await createUser('CLIENT', { farmId: farm2.id })
  member = await createUser('MEMBER', {
    farmId: farm.id,
    plotAccess: [{ plotId: plot.id, viewReports: true, controlIrrigation: true, editPlots: true }],
  })
  as = {}
  for (const [k, u] of Object.entries({ owner, admin, adminBilling, client, client2, member })) {
    tokens[k] = (await login(app, u.email)).token
    as[k] = asUser(app, tokens[k])
  }
})

describe('read-only after expiry', () => {
  it('a new Client is on the free trial', async () => {
    const res = await as.client.get('/api/subscription')
    expect(res.body.status).toMatchObject({ state: 'TRIAL', readOnly: false })
  })

  it('blocks every write for the Client and Members, but stop, reading, profile and paying still work', async () => {
    await expire(client)
    const blocked = await as.client.patch(`/api/plots/${plot.id}`, { name: 'X' })
    expect(blocked.status).toBe(403)
    expect(blocked.body.error.code).toBe('SUBSCRIPTION_EXPIRED')
    expect((await as.member.post(`/api/plots/${plot.id}/irrigation/start`, { liters: 1 })).body.error.code).toBe('SUBSCRIPTION_EXPIRED')
    expect((await as.client.post(`/api/farms/${farm.id}/schedules`, { plotId: plot.id, startTime: '06:00', liters: 1, repeat: 'DAILY' })).status).toBe(403)
    expect((await as.client.post('/api/users', { name: 'M', email: 'm@test.local', role: 'MEMBER' })).status).toBe(403)
    expect((await as.member.put(`/api/plots/${plot.id}/mode`, { irrigationMode: 'AUTOMATIC' })).status).toBe(403)

    // Safety and reading stay open.
    expect((await as.member.post(`/api/plots/${plot.id}/irrigation/stop`)).status).toBe(202)
    expect((await as.client.post(`/api/farms/${farm.id}/irrigation/stop-all`)).status).toBe(202)
    expect((await as.client.get(`/api/farms/${farm.id}/plots`)).status).toBe(200)
    expect((await as.member.patch('/api/me', { language: 'EN' })).status).toBe(200)
    expect((await as.member.get('/api/subscription')).body.status).toEqual({ readOnly: true })

    // Staff are never blocked; other farms aren't affected.
    expect((await as.admin.patch(`/api/plots/${plot.id}`, { name: 'Staff edit' })).status).toBe(200)
  })

  it('a pending payment lifts read-only while it waits for review (48 h)', async () => {
    await expire(client)
    expect((await sendPayment(tokens.client)).status).toBe(201)
    expect((await as.client.patch(`/api/plots/${plot.id}`, { name: 'X' })).status).toBe(200)
    await prisma.payment.updateMany({ data: { createdAt: new Date(Date.now() - 49 * 3600 * 1000) } })
    expect((await as.client.patch(`/api/plots/${plot.id}`, { name: 'Y' })).status).toBe(403)
  })
})

describe('payments', () => {
  it('Client sends a payment: real image only, random private file name, one pending at a time', async () => {
    const res = await sendPayment(tokens.client, { reference: 'TX-1' })
    expect(res.status).toBe(201)
    expect(res.body.payment).toMatchObject({ status: 'PENDING', amount: '150.00', method: 'INSTAPAY' })
    expect(JSON.stringify(res.body)).not.toContain('screenshotPath')
    const row = await prisma.payment.findUnique({ where: { id: res.body.payment.id } })
    expect(row.screenshotPath).toMatch(/^[a-f0-9]{32}\.png$/)
    expect(row.screenshotMime).toBe('image/png')
    expect(existsSync(screenshotPath(row.screenshotPath))).toBe(true)

    expect((await sendPayment(tokens.client)).body.error.code).toBe('PAYMENT_PENDING')
    expect((await sendPayment(tokens.client2, {}, Buffer.from('<html>not an image</html>'), 'x.png')).body.error.code).toBe('FILE_TYPE_NOT_ALLOWED')
    expect((await sendPayment(tokens.client2, {}, null)).body.error.code).toBe('SCREENSHOT_REQUIRED')
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)])
    expect((await sendPayment(tokens.client2, {}, big)).status).toBe(413)
    expect((await sendPayment(tokens.client2, { amount: '-5' })).status).toBe(400)
    expect((await sendPayment(tokens.client2, { method: 'PAYPAL' })).status).toBe(400)
    expect((await sendPayment(tokens.member)).status).toBe(403)
    expect((await sendPayment(tokens.admin)).status).toBe(403)
  })

  it('screenshot: the Client who sent it, the Owner and permitted Admins only', async () => {
    const { payment } = (await sendPayment(tokens.client)).body
    const url = `/api/payments/${payment.id}/screenshot`
    const mine = await as.client.get(url)
    expect(mine.status).toBe(200)
    expect(mine.headers['content-type']).toBe('image/png')
    expect(mine.headers['x-content-type-options']).toBe('nosniff')
    expect((await as.owner.get(url)).status).toBe(200)
    expect((await as.adminBilling.get(url)).status).toBe(200)
    for (const who of ['admin', 'client2', 'member']) expect((await as[who].get(url)).status, who).toBe(404)
    expect((await request(app).get(url)).status).toBe(401)
  })

  it('approve: extends one month, emails the Client in their language, audited; only once', async () => {
    await prisma.user.update({ where: { id: client.id }, data: { language: 'EN' } })
    const { payment } = (await sendPayment(tokens.client)).body
    const sub = await prisma.subscription.findUnique({ where: { clientId: client.id } })
    expect((await as.admin.post(`/api/billing/payments/${payment.id}/approve`)).status).toBe(403)
    const res = await as.adminBilling.post(`/api/billing/payments/${payment.id}/approve`)
    expect(res.status).toBe(200)
    // Paid during the trial → the month starts when the trial ends.
    expect(new Date(res.body.payment.periodStart)).toEqual(sub.freeUntil)
    expect(new Date(res.body.payment.periodEnd)).toEqual(addMonth(sub.freeUntil))
    expect((await as.client.get('/api/subscription')).body.status.state).toBe('ACTIVE')
    expect(testOutbox.at(-1)).toMatchObject({ to: client.email, subject: 'Your Smart Farm payment was approved' })
    expect(await prisma.auditLog.count({ where: { action: 'payment.approve', actorId: adminBilling.id } })).toBe(1)
    expect((await as.owner.post(`/api/billing/payments/${payment.id}/approve`)).status).toBe(409)
  })

  it('after expiry the paid month counts from the payment date', async () => {
    await expire(client)
    const { payment } = (await sendPayment(tokens.client)).body
    const res = await as.owner.post(`/api/billing/payments/${payment.id}/approve`)
    expect(new Date(res.body.payment.periodStart)).toEqual(new Date(payment.createdAt))
  })

  it('reject needs a written reason, which the Client receives', async () => {
    const { payment } = (await sendPayment(tokens.client)).body
    expect((await as.owner.post(`/api/billing/payments/${payment.id}/reject`, {})).status).toBe(400)
    const res = await as.owner.post(`/api/billing/payments/${payment.id}/reject`, { reason: 'Amount does not match' })
    expect(res.body.payment).toMatchObject({ status: 'REJECTED', rejectReason: 'Amount does not match' })
    expect(testOutbox.at(-1).text).toContain('Amount does not match')
    expect((await as.client.get('/api/subscription')).body.payments[0].rejectReason).toBe('Amount does not match')
  })
})

describe('discounts, settings, free periods', () => {
  it("an Admin's discount waits for the Owner; codes apply to payments and count on approval", async () => {
    const created = await as.adminBilling.post('/api/billing/discounts', { kind: 'CODE', code: 'eid-10', percentOff: 10, reason: 'Eid offer', maxUses: 1 })
    expect(created.status).toBe(201)
    expect(created.body.discount).toMatchObject({ code: 'EID-10', status: 'PENDING_APPROVAL' })
    expect((await sendPayment(tokens.client, { discountCode: 'EID-10' })).body.error.code).toBe('DISCOUNT_INVALID')
    expect((await as.adminBilling.post(`/api/billing/discounts/${created.body.discount.id}/approve`)).status).toBe(403)
    expect((await as.owner.post(`/api/billing/discounts/${created.body.discount.id}/approve`)).body.discount.status).toBe('ACTIVE')

    const { payment } = (await sendPayment(tokens.client, { discountCode: 'eid-10' })).body
    expect(payment.discount).toMatchObject({ code: 'EID-10', percentOff: 10 })
    await as.owner.post(`/api/billing/payments/${payment.id}/approve`)
    expect((await prisma.discount.findUnique({ where: { code: 'EID-10' } })).usedCount).toBe(1)
    // maxUses reached
    expect((await sendPayment(tokens.client2, { discountCode: 'EID-10' })).body.error.code).toBe('DISCOUNT_INVALID')
  })

  it('every discount needs a written reason; direct discounts attach automatically', async () => {
    expect((await as.owner.post('/api/billing/discounts', { kind: 'DIRECT', clientId: client.id, amountOff: 50 })).status).toBe(400)
    expect((await as.owner.post('/api/billing/discounts', { kind: 'DIRECT', clientId: client.id, amountOff: 50, percentOff: 5, reason: 'Loyal' })).status).toBe(400)
    const d = await as.owner.post('/api/billing/discounts', { kind: 'DIRECT', clientId: client.id, amountOff: 50, reason: 'Early customer' })
    expect(d.body.discount.status).toBe('ACTIVE')
    expect((await as.client.get('/api/subscription')).body.discounts).toHaveLength(1)
    expect((await as.client2.get('/api/subscription')).body.discounts).toHaveLength(0)
    expect((await sendPayment(tokens.client)).body.payment.discount.amountOff).toBe('50.00')
  })

  it('payment numbers and periods: Owner edits, the Client sees the numbers', async () => {
    expect((await as.adminBilling.put('/api/billing/settings', { instapay: 'x' })).status).toBe(403)
    expect((await as.client.get('/api/billing/settings')).status).toBe(403)
    const res = await as.owner.put('/api/billing/settings', { instapay: 'farm@instapay', vodafoneCash: '01000000000', graceDays: 3 })
    expect(res.body.settings).toMatchObject({ instapay: 'farm@instapay', graceDays: 3, trialDays: 7 })
    expect((await as.client.get('/api/subscription')).body.paymentInfo).toEqual({ instapay: 'farm@instapay', vodafoneCash: '01000000000' })
    expect((await as.owner.put('/api/billing/settings', { trialDays: -1 })).status).toBe(400)
  })

  it('extending the free period ends read-only, and is audited', async () => {
    await expire(client)
    const until = new Date(Date.now() + 30 * DAY).toISOString()
    const res = await as.adminBilling.put(`/api/billing/subscriptions/${client.id}/free-until`, { freeUntil: until, note: 'Demo for the exhibition' })
    expect(res.body.status).toMatchObject({ state: 'TRIAL', readOnly: false })
    expect((await as.client.patch(`/api/plots/${plot.id}`, { name: 'Works again' })).status).toBe(200)
    const entry = await prisma.auditLog.findFirst({ where: { action: 'subscription.free_period' } })
    expect(entry.details.note).toBe('Demo for the exhibition')
  })

  it('income report: JSON and Excel, managers only', async () => {
    const { payment } = (await sendPayment(tokens.client, { amount: '150.5', method: 'VODAFONE_CASH' })).body
    await as.owner.post(`/api/billing/payments/${payment.id}/approve`)
    const res = await as.adminBilling.get('/api/billing/reports/income')
    expect(res.body.totals).toMatchObject({ approvedCount: 1, approvedAmount: 150.5 })
    expect(res.body.byMethod.VODAFONE_CASH).toEqual({ count: 1, amount: 150.5 })
    expect(res.body.clients.ACTIVE + res.body.clients.TRIAL).toBe(2)
    const xlsx = await as.owner.get('/api/billing/reports/income?format=xlsx').buffer(true).parse(binary)
    expect(xlsx.headers['content-type']).toContain('spreadsheetml')
    expect(xlsx.body.subarray(0, 2).toString()).toBe('PK')
    expect((await as.admin.get('/api/billing/reports/income')).status).toBe(403)
  })
})

describe('receipts (step 4b)', () => {
  const year = () => zonedParts(new Date(), 'Africa/Cairo').year
  const approve = async (who, paymentId) => (await as[who].post(`/api/billing/payments/${paymentId}/approve`)).body.payment

  it('every approved payment gets a receipt with a sequential number and all the details', async () => {
    await as.owner.post('/api/billing/discounts', { kind: 'DIRECT', clientId: client.id, percentOff: 20, reason: 'Early customer' })
    const { payment } = (await sendPayment(tokens.client, { method: 'VODAFONE_CASH', amount: '120', reference: 'VC-77' })).body
    expect(payment.receipt).toBeNull()
    const approved = await approve('adminBilling', payment.id)
    expect(approved.receipt.number).toBe(`SF-${year()}-0001`)

    const res = await as.client.get(`/api/receipts/${approved.receipt.id}`)
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toContain('no-store')
    expect(res.body.receipt).toMatchObject({
      number: `SF-${year()}-0001`,
      paymentId: payment.id,
      client: { name: client.name, email: client.email },
      farmName: farm.name,
      periodStart: approved.periodStart,
      periodEnd: approved.periodEnd,
      method: 'VODAFONE_CASH',
      amount: '120.00',
      currency: 'EGP',
      reference: 'VC-77',
      discount: { percentOff: 20, amountOff: null, reason: 'Early customer' },
      approvedBy: adminBilling.name,
    })
    expect(JSON.stringify(res.body)).not.toContain('screenshot')

    // The next approval (another Client) takes the next number; a rejected payment gets none.
    const p2 = (await sendPayment(tokens.client2)).body.payment
    expect((await approve('owner', p2.id)).receipt.number).toBe(`SF-${year()}-0002`)
    expect((await as.client.post('/api/billing/payments/x/approve')).status).toBe(403)
    const p3 = (await sendPayment(tokens.client)).body.payment
    const rejected = (await as.owner.post(`/api/billing/payments/${p3.id}/reject`, { reason: 'Amount not received' })).body.payment
    expect(rejected.receipt).toBeNull()
    expect(await prisma.receipt.count()).toBe(2)

    // Listed with the payment: the Client's Subscription page and the managers' payments list.
    const mine = (await as.client.get('/api/subscription')).body.payments
    expect(mine.find((p) => p.id === payment.id).receipt).toEqual(approved.receipt)
    const all = (await as.owner.get('/api/billing/payments?status=APPROVED')).body.payments
    expect(all.map((p) => p.receipt.number).sort()).toEqual([`SF-${year()}-0001`, `SF-${year()}-0002`])
    expect(await prisma.auditLog.count({ where: { action: 'payment.approve', details: { path: ['receipt'], equals: `SF-${year()}-0001` } } })).toBe(1)
  })

  it('visible to its Client, the Owner and permitted Admins only', async () => {
    const { payment } = (await sendPayment(tokens.client)).body
    const { receipt } = await approve('owner', payment.id)
    const url = `/api/receipts/${receipt.id}`
    for (const who of ['client', 'owner', 'adminBilling']) expect((await as[who].get(url)).status, who).toBe(200)
    for (const who of ['admin', 'client2', 'member']) expect((await as[who].get(url)).status, who).toBe(404)
    expect((await request(app).get(url)).status).toBe(401)
    expect((await as.client.get('/api/receipts/not-a-uuid')).status).toBe(400)
  })

  it('numbers are never reused, and an issued receipt never changes', async () => {
    const first = await approve('owner', (await sendPayment(tokens.client2)).body.payment.id)
    // Deleting the Client deletes their payments, but the receipt and its number stay.
    await prisma.user.delete({ where: { id: client2.id } })
    const kept = await prisma.receipt.findUnique({ where: { id: first.receipt.id } })
    expect(kept).toMatchObject({ number: `SF-${year()}-0001`, paymentId: null, clientId: null, clientName: client2.name })
    expect((await as.owner.get(`/api/receipts/${kept.id}`)).status).toBe(200)

    await prisma.farm.update({ where: { id: farm.id }, data: { name: 'Renamed' } })
    const second = await approve('owner', (await sendPayment(tokens.client)).body.payment.id)
    expect(second.receipt.number).toBe(`SF-${year()}-0002`)
    await prisma.farm.update({ where: { id: farm.id }, data: { name: 'Renamed again' } })
    expect((await as.client.get(`/api/receipts/${second.receipt.id}`)).body.receipt.farmName).toBe('Renamed')
  })

  it('two approvals at the same moment get different numbers', async () => {
    const a = (await sendPayment(tokens.client)).body.payment
    const b = (await sendPayment(tokens.client2)).body.payment
    const [ra, rb] = await Promise.all([approve('owner', a.id), approve('adminBilling', b.id)])
    expect([ra.receipt.number, rb.receipt.number].sort()).toEqual([`SF-${year()}-0001`, `SF-${year()}-0002`])
  })
})

describe('cash payments', () => {
  const year = () => zonedParts(new Date(), 'Africa/Cairo').year
  const day = (d) => new Date(d).toISOString().slice(0, 10)

  it('the Client pays cash: no screenshot, waits until a manager confirms the money was received', async () => {
    await expire(client)
    const res = await sendPayment(tokens.client, { method: 'CASH', amount: '150', note: 'Handed to Ahmed at the farm' }, null)
    expect(res.status).toBe(201)
    expect(res.body.payment).toMatchObject({ method: 'CASH', status: 'PENDING', hasScreenshot: false, note: 'Handed to Ahmed at the farm', recorded: false })
    const row = await prisma.payment.findUnique({ where: { id: res.body.payment.id } })
    expect(row.screenshotPath).toBeNull()
    expect((await as.client.get(`/api/payments/${row.id}/screenshot`)).status).toBe(404)
    // Same rules as a transfer: one pending payment at a time, and read-only is held off while it waits.
    expect((await sendPayment(tokens.client, { method: 'CASH' }, null)).body.error.code).toBe('PAYMENT_PENDING')
    expect((await as.client.get('/api/subscription')).body.status.readOnly).toBe(false)
    // A transfer still needs its screenshot.
    expect((await sendPayment(tokens.client2, { method: 'INSTAPAY' }, null)).body.error.code).toBe('SCREENSHOT_REQUIRED')

    // Only the Owner or an Admin with the subscriptions permission confirms it.
    expect((await as.admin.post(`/api/billing/payments/${row.id}/approve`)).status).toBe(403)
    const approved = (await as.adminBilling.post(`/api/billing/payments/${row.id}/approve`)).body.payment
    expect(approved).toMatchObject({ status: 'APPROVED', method: 'CASH' })
    expect(approved.receipt.number).toBe(`SF-${year()}-0001`)
    const receipt = (await as.client.get(`/api/receipts/${approved.receipt.id}`)).body.receipt
    expect(receipt).toMatchObject({ method: 'CASH', amount: '150.00', approvedBy: adminBilling.name })
    const status = (await as.client.get('/api/subscription')).body.status
    expect(status).toMatchObject({ state: 'ACTIVE', readOnly: false })
    expect(await prisma.auditLog.count({ where: { action: 'payment.approve', details: { path: ['method'], equals: 'CASH' } } })).toBe(1)
  })

  it('a manager records cash for a Client: approved at once, receipt, extends the subscription, audited', async () => {
    const before = (await as.owner.get('/api/billing/subscriptions')).body.subscriptions.find((s) => s.client.id === client.id).status.endsAt
    const res = await as.owner.post('/api/billing/payments/cash', { clientId: client.id, amount: 200, paidAt: day(Date.now()), note: 'Paid at the office' })
    expect(res.status).toBe(201)
    expect(res.body.payment).toMatchObject({ method: 'CASH', status: 'APPROVED', recorded: true, note: 'Paid at the office', amount: '200.00' })
    // Default period: the next month of the subscription (from the trial end).
    expect(res.body.payment.periodStart).toBe(before)
    expect(new Date(res.body.subscriptionEndsAt) > new Date(before)).toBe(true)
    const receipt = (await as.client.get(`/api/receipts/${res.body.payment.receipt.id}`)).body.receipt
    expect(receipt).toMatchObject({ method: 'CASH', amount: '200.00', approvedBy: owner.name, client: { name: client.name } })
    expect((await as.client.get('/api/subscription')).body.payments[0]).toMatchObject({ method: 'CASH', recorded: true })
    expect(await prisma.auditLog.count({ where: { action: 'payment.record_cash' } })).toBe(1)
    expect(await prisma.auditLog.count({ where: { action: 'payment.approve' } })).toBe(1)

    // A chosen period (Cairo days); a period in the past never shortens the subscription.
    const ends = (await prisma.subscription.findUnique({ where: { clientId: client.id } })).paidUntil
    const old = await as.adminBilling.post('/api/billing/payments/cash', { clientId: client.id, amount: 50, paidAt: '2026-01-05', periodStart: '2026-01-01', periodEnd: '2026-02-01' })
    expect(old.status).toBe(201)
    expect(old.body.payment.periodStart).toBe('2025-12-31T22:00:00.000Z') // 1 Jan 00:00 Cairo
    expect((await prisma.subscription.findUnique({ where: { clientId: client.id } })).paidUntil).toEqual(ends)
  })

  it('recording cash: managers only, a real Client, valid dates, not over a pending payment', async () => {
    const ok = { clientId: client.id, amount: 100, paidAt: day(Date.now()) }
    expect((await as.admin.post('/api/billing/payments/cash', ok)).status).toBe(403)
    expect((await as.client.post('/api/billing/payments/cash', ok)).status).toBe(403)
    expect((await as.owner.post('/api/billing/payments/cash', { ...ok, clientId: member.id })).status).toBe(404)
    for (const bad of [{ amount: 0 }, { amount: 10.001 }, { paidAt: '10/12/2026' }, { note: '' }, { method: 'CASH' }]) {
      expect((await as.owner.post('/api/billing/payments/cash', { ...ok, ...bad })).status, JSON.stringify(bad)).toBe(400)
    }
    expect((await as.owner.post('/api/billing/payments/cash', { ...ok, paidAt: day(Date.now() + 3 * DAY) })).body.error.code).toBe('PAID_AT_IN_FUTURE')
    expect((await as.owner.post('/api/billing/payments/cash', { ...ok, periodStart: '2027-01-01' })).body.error.code).toBe('PERIOD_START_AND_END')
    expect((await as.owner.post('/api/billing/payments/cash', { ...ok, periodStart: '2027-02-01', periodEnd: '2027-01-01' })).body.error.code).toBe('INVALID_PERIOD')
    expect((await as.owner.post('/api/billing/payments/cash', { ...ok, periodStart: '2027-01-01', periodEnd: '2028-06-01' })).body.error.code).toBe('INVALID_PERIOD')
    await sendPayment(tokens.client)
    expect((await as.owner.post('/api/billing/payments/cash', ok)).body.error.code).toBe('PAYMENT_PENDING')
    expect(await prisma.payment.count({ where: { recorded: true } })).toBe(0)
  })
})

describe('report exports', () => {
  beforeEach(async () => {
    await prisma.plot.update({ where: { id: plot.id }, data: { name: '=cmd|calc' } })
    await prisma.irrigationRun.create({
      data: { farmId: farm.id, plotId: plot.id, piRunId: 'r1', source: 'SCHEDULED', status: 'DONE', deliveredLiters: 1.2, startedAt: new Date(), endedAt: new Date() },
    })
  })

  it('CSV in the user\'s language, injection-safe', async () => {
    const res = await as.client.get(`/api/farms/${farm.id}/reports/export?days=7&format=csv`)
    expect(res.status).toBe(200)
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="smart-farm-report-7d-/)
    expect(res.text).toContain('الحوض')
    expect(res.text).toContain('مجدول')
    expect(res.text).toContain("1 — =cmd|calc") // the cell starts with "1", so it's safe as is
  })

  it('Excel, and Members only get plots with viewReports', async () => {
    const xlsx = await as.client.get(`/api/farms/${farm.id}/reports/export?format=xlsx`).buffer(true).parse(binary)
    expect(xlsx.body.subarray(0, 2).toString()).toBe('PK')
    await prisma.plotAccess.updateMany({ where: { userId: member.id }, data: { viewReports: false } })
    const csv = await as.member.get(`/api/farms/${farm.id}/reports/export?format=csv`)
    expect(csv.text.trim().split('\r\n')).toHaveLength(1) // header only
    expect((await as.client2.get(`/api/farms/${farm.id}/reports/export`)).status).toBe(404)
  })
})

describe('email jobs', () => {
  it('"ends soon" and "expired" reminders are sent once per period', async () => {
    await prisma.subscription.create({ data: { clientId: client.id, freeUntil: new Date(Date.now() + 3 * DAY) } })
    await prisma.subscription.create({ data: { clientId: client2.id, freeUntil: new Date(Date.now() - 5 * DAY) } })
    expect(await runSubscriptionReminders()).toBe(2)
    expect(testOutbox.find((m) => m.to === client.email).subject).toContain('3')
    expect(testOutbox.find((m) => m.to === client2.email).subject).toBe('اشتراكك في سمارت فارم خلص')
    expect(await runSubscriptionReminders()).toBe(0)
  })

  it('weekly report: Sunday 08:00 Cairo, only for users who turned it on, once a week', async () => {
    expect(weeklyReportDue(new Date('2026-12-20T06:30:00Z'))).toBe(true) // Sunday 08:30 Cairo
    expect(weeklyReportDue(new Date('2026-12-20T05:30:00Z'))).toBe(false) // 07:30
    expect(weeklyReportDue(new Date('2026-12-21T06:30:00Z'))).toBe(false) // Monday
    await prisma.user.update({ where: { id: member.id }, data: { notificationPrefs: { email: true, inApp: true, weeklyReport: true } } })
    await prisma.irrigationRun.create({
      data: { farmId: farm.id, plotId: plot.id, piRunId: 'w1', source: 'MANUAL', status: 'DONE', deliveredLiters: 2.5, startedAt: new Date(Date.now() - DAY), createdAt: new Date(Date.now() - DAY) },
    })
    expect(await runWeeklyReports(new Date(), { force: true })).toBe(1)
    const mail = testOutbox.at(-1)
    expect(mail.to).toBe(member.email)
    expect(mail.text).toContain(farm.name)
    expect(mail.text).toContain('2.5 لتر')
    expect(await runWeeklyReports(new Date(), { force: true })).toBe(0)
  })
})
