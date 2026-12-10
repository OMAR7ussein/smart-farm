import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { authenticate, requireRole } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { idParams, uuid } from '../validation/common.js'
import { addDays, zonedToUtc } from '../services/time.js'
import { canManageSubscriptions } from '../auth/permissions.js'
import {
  clientStatus,
  getBillingSettings,
  getOrCreateSubscription,
  paymentPeriod,
  saveBillingSettings,
  subscriptionEnd,
} from '../services/subscriptions.js'
import { sendPaymentApprovedEmail, sendPaymentRejectedEmail } from '../services/emails.js'
import { incomeReport, incomeWorkbook } from '../services/income.js'
import { audit } from '../services/audit.js'
import { issueReceipt } from '../services/receipts.js'
import { serializeDiscount, serializePayment, serializeStatus } from './billingSerializers.js'

// Managing subscriptions: the Owner, and Admins the Owner gave the
// subscriptions permission. Reviewing payments (a rejection needs a written
// reason; approving a cash payment means "the money was received"), recording
// a cash payment for a Client (approved at once, same rules), free periods, discounts (always with a written reason; an Admin's
// discount waits for the Owner's approval), payment numbers and periods, and
// income reports. Every decision is in the audit log.
export const billingRouter = Router()
billingRouter.use(authenticate, (req, res, next) => {
  if (!canManageSubscriptions(req.user)) throw new HttpError(403, 'FORBIDDEN')
  next()
})

const reason = z.string().trim().min(3).max(500)
// What a receipt copies from its payment; the lists also show the receipt.
const receiptSource = { discount: true, subscription: { include: { client: { include: { farm: { select: { name: true } } } } } } }
const paymentInclude = { ...receiptSource, receipt: { select: { id: true, number: true } } }

// ───────────────────────────── subscriptions ─────────────────────────────

billingRouter.get('/subscriptions', async (req, res) => {
  const settings = await getBillingSettings()
  const clients = await prisma.user.findMany({
    where: { role: 'CLIENT' },
    include: { farm: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  })
  const list = []
  for (const c of clients) {
    const s = await clientStatus(c, settings)
    list.push({
      client: { id: c.id, name: c.name, email: c.email, active: c.active, farm: c.farm },
      freeUntil: s.subscription.freeUntil,
      paidUntil: s.subscription.paidUntil,
      status: serializeStatus(s),
    })
  }
  res.json({ subscriptions: list })
})

// Extend or change the free period (trial) of one Client.
billingRouter.put(
  '/subscriptions/:id/free-until',
  validate({ params: idParams, body: z.object({ freeUntil: z.iso.datetime(), note: z.string().trim().max(500).optional() }).strict() }),
  async (req, res) => {
    const client = await prisma.user.findUnique({ where: { id: req.params.id } })
    if (!client || client.role !== 'CLIENT') throw new HttpError(404, 'CLIENT_NOT_FOUND')
    const sub = await getOrCreateSubscription(client, await getBillingSettings())
    const updated = await prisma.subscription.update({ where: { id: sub.id }, data: { freeUntil: new Date(req.body.freeUntil) } })
    await audit(req, {
      action: 'subscription.free_period',
      farmId: client.farmId,
      entityType: 'subscription',
      entityId: sub.id,
      details: { clientEmail: client.email, from: sub.freeUntil, to: updated.freeUntil, note: req.body.note ?? null },
    })
    res.json({ status: serializeStatus(await clientStatus(client)) })
  },
)

// ─────────────────────────────── payments ───────────────────────────────

billingRouter.get(
  '/payments',
  validate({
    query: z.object({
      status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'all']).default('PENDING'),
      clientId: uuid.optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }),
  }),
  async (req, res) => {
    const { status, clientId, limit } = req.validQuery
    const payments = await prisma.payment.findMany({
      where: { ...(status !== 'all' && { status }), ...(clientId && { subscription: { clientId } }) },
      include: paymentInclude,
      orderBy: { createdAt: status === 'PENDING' ? 'asc' : 'desc' },
      take: limit,
    })
    res.json({ payments: payments.map((p) => serializePayment(p)) })
  },
)

async function loadPending(id) {
  const payment = await prisma.payment.findUnique({ where: { id }, include: paymentInclude })
  if (!payment) throw new HttpError(404, 'PAYMENT_NOT_FOUND')
  if (payment.status !== 'PENDING') throw new HttpError(409, 'PAYMENT_ALREADY_REVIEWED')
  return payment
}

/**
 * Approves a pending payment (for cash: the money was received): sets the
 * period it pays for (the next month by default, or `period`), extends the
 * subscription, issues the receipt, emails the Client, writes the audit log.
 */
async function approvePayment(req, id, period = null) {
  const pending = await loadPending(id)
  const now = new Date()
  await prisma.$transaction(async (tx) => {
    // Re-read inside the transaction so two reviewers can't both approve.
    const sub = await tx.subscription.findUnique({ where: { id: pending.subscriptionId } })
    const { periodStart, periodEnd } = period ?? paymentPeriod(sub, pending.paidAt ?? pending.createdAt)
    const { count } = await tx.payment.updateMany({
      where: { id: pending.id, status: 'PENDING' },
      data: { status: 'APPROVED', reviewedById: req.user.id, reviewedAt: now, periodStart, periodEnd },
    })
    if (!count) throw new HttpError(409, 'PAYMENT_ALREADY_REVIEWED')
    // Never shortens a subscription (a recorded payment may cover an earlier period).
    const paidUntil = sub.paidUntil && sub.paidUntil > periodEnd ? sub.paidUntil : periodEnd
    await tx.subscription.update({ where: { id: sub.id }, data: { paidUntil } })
    if (pending.discountId) await tx.discount.update({ where: { id: pending.discountId }, data: { usedCount: { increment: 1 } } })
    // Every approved payment gets its receipt in the same transaction.
    const approved = await tx.payment.findUnique({ where: { id: pending.id }, include: receiptSource })
    await issueReceipt(tx, approved, req.user, now)
  })
  const payment = await prisma.payment.findUnique({ where: { id: pending.id }, include: paymentInclude })
  const client = payment.subscription.client
  await sendPaymentApprovedEmail(client, payment)
  await audit(req, {
    action: 'payment.approve',
    farmId: client.farmId,
    entityType: 'payment',
    entityId: payment.id,
    details: {
      clientEmail: client.email,
      method: payment.method,
      amount: payment.amount.toFixed(2),
      periodStart: payment.periodStart,
      periodEnd: payment.periodEnd,
      receipt: payment.receipt.number,
    },
  })
  return payment
}

billingRouter.post('/payments/:id/approve', validate({ params: idParams }), async (req, res) => {
  res.json({ payment: serializePayment(await approvePayment(req, req.params.id)) })
})

// Cash the Owner / a permitted Admin received from a Client: recorded and
// approved at once (same period rules, receipt, email and audit as an
// approval). The period defaults to the next month of the subscription.
// Dates are days in the platform time zone (Africa/Cairo).
const PLATFORM_TZ = 'Africa/Cairo'
const day = z.iso.date()
billingRouter.post(
  '/payments/cash',
  validate({
    body: z
      .object({
        clientId: uuid,
        amount: z.number().positive().max(1_000_000).multipleOf(0.01),
        paidAt: day,
        periodStart: day.optional(),
        periodEnd: day.optional(),
        note: z.string().trim().min(1).max(500).optional(),
      })
      .strict(),
  }),
  async (req, res) => {
    const b = req.body
    const client = await prisma.user.findUnique({ where: { id: b.clientId } })
    if (!client || client.role !== 'CLIENT') throw new HttpError(404, 'CLIENT_NOT_FOUND')
    const paidAt = zonedToUtc(b.paidAt, '00:00', PLATFORM_TZ)
    if (paidAt > new Date()) throw new HttpError(400, 'PAID_AT_IN_FUTURE')
    if ((b.periodStart === undefined) !== (b.periodEnd === undefined)) throw new HttpError(400, 'PERIOD_START_AND_END')
    let period = null
    if (b.periodStart) {
      period = { periodStart: zonedToUtc(b.periodStart, '00:00', PLATFORM_TZ), periodEnd: zonedToUtc(b.periodEnd, '00:00', PLATFORM_TZ) }
      const tooLong = zonedToUtc(addDays(b.periodStart, 366), '00:00', PLATFORM_TZ)
      if (period.periodEnd <= period.periodStart || period.periodEnd > tooLong) throw new HttpError(400, 'INVALID_PERIOD')
    }
    const sub = await getOrCreateSubscription(client, await getBillingSettings())
    // One open payment at a time: review the Client's pending one first.
    if (await prisma.payment.count({ where: { subscriptionId: sub.id, status: 'PENDING' } })) throw new HttpError(409, 'PAYMENT_PENDING')
    const created = await prisma.payment.create({
      data: {
        subscriptionId: sub.id,
        submittedById: req.user.id,
        method: 'CASH',
        amount: b.amount.toFixed(2),
        note: b.note ?? null,
        recorded: true,
        paidAt,
      },
    })
    await audit(req, {
      action: 'payment.record_cash',
      farmId: client.farmId,
      entityType: 'payment',
      entityId: created.id,
      details: { clientEmail: client.email, amount: created.amount.toFixed(2), paidAt: b.paidAt, periodStart: b.periodStart ?? null, periodEnd: b.periodEnd ?? null, note: b.note ?? null },
    })
    const payment = await approvePayment(req, created.id, period)
    res.status(201).json({ payment: serializePayment(payment), subscriptionEndsAt: subscriptionEnd(await prisma.subscription.findUnique({ where: { id: sub.id } })) })
  },
)

billingRouter.post(
  '/payments/:id/reject',
  validate({ params: idParams, body: z.object({ reason }).strict() }),
  async (req, res) => {
    const pending = await loadPending(req.params.id)
    const { count } = await prisma.payment.updateMany({
      where: { id: pending.id, status: 'PENDING' },
      data: { status: 'REJECTED', rejectReason: req.body.reason, reviewedById: req.user.id, reviewedAt: new Date() },
    })
    if (!count) throw new HttpError(409, 'PAYMENT_ALREADY_REVIEWED')
    const payment = await prisma.payment.findUnique({ where: { id: pending.id }, include: paymentInclude })
    const client = payment.subscription.client
    await sendPaymentRejectedEmail(client, payment)
    await audit(req, {
      action: 'payment.reject',
      farmId: client.farmId,
      entityType: 'payment',
      entityId: payment.id,
      details: { clientEmail: client.email, amount: payment.amount.toFixed(2), reason: req.body.reason },
    })
    res.json({ payment: serializePayment(payment) })
  },
)

// ─────────────────────────────── discounts ───────────────────────────────

billingRouter.get('/discounts', async (req, res) => {
  const discounts = await prisma.discount.findMany({ orderBy: { createdAt: 'desc' } })
  res.json({ discounts: discounts.map((d) => serializeDiscount(d)) })
})

billingRouter.post(
  '/discounts',
  validate({
    body: z
      .object({
        kind: z.enum(['DIRECT', 'CODE']),
        clientId: uuid.optional(),
        code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,32}$/, 'INVALID_CODE').optional(),
        percentOff: z.number().int().min(1).max(100).optional(),
        amountOff: z.number().positive().max(1_000_000).optional(),
        reason,
        maxUses: z.number().int().min(1).max(100_000).optional(),
        validUntil: z.iso.datetime().optional(),
      })
      .strict(),
  }),
  async (req, res) => {
    const b = req.body
    if ((b.percentOff === undefined) === (b.amountOff === undefined)) throw new HttpError(400, 'PERCENT_OR_AMOUNT')
    if (b.kind === 'DIRECT') {
      if (!b.clientId || b.code) throw new HttpError(400, 'DIRECT_NEEDS_CLIENT')
      const client = await prisma.user.findUnique({ where: { id: b.clientId }, select: { role: true } })
      if (client?.role !== 'CLIENT') throw new HttpError(404, 'CLIENT_NOT_FOUND')
    } else {
      if (!b.code || b.clientId) throw new HttpError(400, 'CODE_REQUIRED')
      if (await prisma.discount.findUnique({ where: { code: b.code }, select: { id: true } })) throw new HttpError(409, 'CODE_TAKEN')
    }
    if (b.validUntil && new Date(b.validUntil) <= new Date()) throw new HttpError(400, 'VALID_UNTIL_IN_PAST')

    // The Owner's discounts apply at once; an Admin's wait for the Owner.
    const byOwner = req.user.role === 'OWNER'
    const discount = await prisma.discount.create({
      data: {
        kind: b.kind,
        clientId: b.clientId ?? null,
        code: b.code ?? null,
        percentOff: b.percentOff ?? null,
        amountOff: b.amountOff !== undefined ? b.amountOff.toFixed(2) : null,
        reason: b.reason,
        maxUses: b.maxUses ?? null,
        validUntil: b.validUntil ? new Date(b.validUntil) : null,
        status: byOwner ? 'ACTIVE' : 'PENDING_APPROVAL',
        createdById: req.user.id,
        ...(byOwner && { approvedById: req.user.id, approvedAt: new Date() }),
      },
    })
    await audit(req, { action: 'discount.create', entityType: 'discount', entityId: discount.id, details: { ...b, status: discount.status } })
    res.status(201).json({ discount: serializeDiscount(discount) })
  },
)

async function loadDiscount(id) {
  const d = await prisma.discount.findUnique({ where: { id } })
  if (!d) throw new HttpError(404, 'DISCOUNT_NOT_FOUND')
  return d
}

for (const [action, to] of [
  ['approve', 'ACTIVE'],
  ['reject', 'REJECTED'],
]) {
  billingRouter.post(`/discounts/:id/${action}`, requireRole('OWNER'), validate({ params: idParams }), async (req, res) => {
    const d = await loadDiscount(req.params.id)
    if (d.status !== 'PENDING_APPROVAL') throw new HttpError(409, 'DISCOUNT_NOT_PENDING')
    const discount = await prisma.discount.update({
      where: { id: d.id },
      data: { status: to, ...(to === 'ACTIVE' && { approvedById: req.user.id, approvedAt: new Date() }) },
    })
    await audit(req, { action: `discount.${action}`, entityType: 'discount', entityId: d.id, details: { reason: d.reason } })
    res.json({ discount: serializeDiscount(discount) })
  })
}

billingRouter.post('/discounts/:id/disable', validate({ params: idParams }), async (req, res) => {
  const d = await loadDiscount(req.params.id)
  if (!['ACTIVE', 'PENDING_APPROVAL'].includes(d.status)) throw new HttpError(409, 'DISCOUNT_NOT_ACTIVE')
  const discount = await prisma.discount.update({ where: { id: d.id }, data: { status: 'DISABLED' } })
  await audit(req, { action: 'discount.disable', entityType: 'discount', entityId: d.id })
  res.json({ discount: serializeDiscount(discount) })
})

// ─────────────────────────────── settings ───────────────────────────────

billingRouter.get('/settings', async (req, res) => {
  res.json({ settings: await getBillingSettings() })
})

// Payment numbers and periods: the Owner only.
billingRouter.put(
  '/settings',
  requireRole('OWNER'),
  validate({
    body: z
      .object({
        instapay: z.string().trim().max(100),
        vodafoneCash: z.string().trim().max(100),
        trialDays: z.number().int().min(0).max(365),
        noticeDays: z.number().int().min(0).max(60),
        graceDays: z.number().int().min(0).max(60),
        reviewHoldHours: z.number().int().min(0).max(720),
      })
      .partial()
      .strict(),
  }),
  async (req, res) => {
    const before = await getBillingSettings()
    await saveBillingSettings(req.body, req.user.id)
    const after = await getBillingSettings()
    const changes = Object.fromEntries(Object.keys(req.body).filter((k) => before[k] !== after[k]).map((k) => [k, { from: before[k], to: after[k] }]))
    if (Object.keys(changes).length) await audit(req, { action: 'billing.settings.update', entityType: 'settings', details: { changes } })
    res.json({ settings: after })
  },
)

// ──────────────────────────── income reports ────────────────────────────

billingRouter.get(
  '/reports/income',
  validate({ query: z.object({ from: z.iso.date().optional(), to: z.iso.date().optional(), format: z.enum(['json', 'xlsx']).default('json') }) }),
  async (req, res) => {
    const report = await incomeReport(req.validQuery)
    if (req.validQuery.format === 'json') return res.json(report)
    const buffer = await incomeWorkbook(report, req.user.language)
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.set('Content-Disposition', `attachment; filename="smart-farm-income-${report.from}-${report.to}.xlsx"`)
    res.send(Buffer.from(buffer))
  },
)
