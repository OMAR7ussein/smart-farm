import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { prisma } from '../db.js'
import { authenticate } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { idParams } from '../validation/common.js'
import { canManageSubscriptions } from '../auth/permissions.js'
import {
  clientStatus,
  discountUsable,
  farmIsReadOnly,
  getBillingSettings,
  getOrCreateSubscription,
} from '../services/subscriptions.js'
import { MAX_SCREENSHOT_BYTES, deleteScreenshot, saveScreenshot, screenshotPath } from '../services/uploads.js'
import { audit } from '../services/audit.js'
import { serializeReceipt } from '../services/receipts.js'
import { serializeDiscount, serializePayment, serializeStatus } from './billingSerializers.js'

// The Client's side of subscriptions: see the status and the payment
// numbers, send a payment (InstaPay / Vodafone Cash + screenshot, or cash
// handed over in person: no screenshot, it waits until the Owner / a permitted
// Admin confirms the money was received), see past payments. Not behind the
// read-only gate: an expired Client must be able to pay.
export const subscriptionRouter = Router()

// Memory only; the file is written to disk after its real type is checked.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SCREENSHOT_BYTES, files: 1, fields: 10, fieldSize: 1024 },
}).single('screenshot')

subscriptionRouter.get('/subscription', authenticate, async (req, res) => {
  const u = req.user
  if (u.role === 'MEMBER') {
    // Members only need to know whether the website is read-only for them.
    return res.json({ status: { readOnly: u.farmId ? await farmIsReadOnly(u.farmId) : false } })
  }
  if (u.role !== 'CLIENT') return res.json({ status: null })

  const settings = await getBillingSettings()
  const status = await clientStatus(u, settings)
  const [payments, discounts] = await Promise.all([
    prisma.payment.findMany({
      where: { subscriptionId: status.subscription.id },
      include: { discount: true, receipt: { select: { id: true, number: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.discount.findMany({ where: { kind: 'DIRECT', clientId: u.id, status: 'ACTIVE' } }),
  ])
  res.json({
    status: serializeStatus(status),
    paymentInfo: { instapay: settings.instapay, vodafoneCash: settings.vodafoneCash },
    discounts: discounts.filter((d) => discountUsable(d)).map((d) => serializeDiscount(d, { forClient: true })),
    payments: payments.map((p) => serializePayment(p, { forClient: true })),
  })
})

const paymentBody = z
  .object({
    method: z.enum(['INSTAPAY', 'VODAFONE_CASH', 'CASH']),
    amount: z.coerce.number().positive().max(1_000_000).multipleOf(0.01),
    reference: z.string().trim().min(1).max(100).optional(),
    discountCode: z.string().trim().toUpperCase().max(32).optional(),
    note: z.string().trim().min(1).max(500).optional(),
  })
  .strict()

subscriptionRouter.post(
  '/subscription/payments',
  authenticate,
  // Role check before reading any file into memory.
  (req, res, next) => {
    if (req.user.role !== 'CLIENT') throw new HttpError(403, 'FORBIDDEN')
    next()
  },
  upload,
  validate({ body: paymentBody }),
  async (req, res) => {
    const client = req.user
    const cash = req.body.method === 'CASH'
    // A transfer needs its screenshot; cash has none (a file sent with it is not kept).
    if (!cash && !req.file) throw new HttpError(400, 'SCREENSHOT_REQUIRED')
    const settings = await getBillingSettings()
    const sub = await getOrCreateSubscription(client, settings)
    if (await prisma.payment.count({ where: { subscriptionId: sub.id, status: 'PENDING' } })) {
      throw new HttpError(409, 'PAYMENT_PENDING')
    }

    // A code the Client typed, or else a direct discount given to them.
    let discount = null
    if (req.body.discountCode) {
      discount = await prisma.discount.findUnique({ where: { code: req.body.discountCode } })
      if (!discount || discount.kind !== 'CODE' || !discountUsable(discount)) throw new HttpError(400, 'DISCOUNT_INVALID')
    } else {
      const direct = await prisma.discount.findMany({ where: { kind: 'DIRECT', clientId: client.id, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } })
      discount = direct.find((d) => discountUsable(d)) ?? null
    }

    const { fileName, mime } = cash ? { fileName: null, mime: null } : await saveScreenshot(req.file.buffer)
    let payment
    try {
      payment = await prisma.payment.create({
        data: {
          subscriptionId: sub.id,
          submittedById: client.id,
          method: req.body.method,
          amount: req.body.amount.toFixed(2),
          reference: req.body.reference ?? null,
          note: req.body.note ?? null,
          discountId: discount?.id ?? null,
          screenshotPath: fileName,
          screenshotMime: mime,
        },
        include: { discount: true },
      })
    } catch (err) {
      if (fileName) await deleteScreenshot(fileName)
      throw err
    }
    await audit(req, {
      action: 'payment.submit',
      farmId: client.farmId,
      entityType: 'payment',
      entityId: payment.id,
      details: { method: payment.method, amount: payment.amount.toFixed(2), discountId: payment.discountId },
    })
    res.status(201).json({ payment: serializePayment(payment, { forClient: true }) })
  },
)

// The screenshot: only the Client who sent it, the Owner, and Admins with the subscriptions permission.
subscriptionRouter.get('/payments/:id/screenshot', authenticate, validate({ params: idParams }), async (req, res) => {
  const payment = await prisma.payment.findUnique({ where: { id: req.params.id }, include: { subscription: { select: { clientId: true } } } })
  const allowed = payment && (canManageSubscriptions(req.user) || payment.subscription.clientId === req.user.id)
  if (!allowed) throw new HttpError(404, 'PAYMENT_NOT_FOUND')
  if (!payment.screenshotPath) throw new HttpError(404, 'FILE_NOT_FOUND') // cash: no screenshot
  res.set('Content-Type', payment.screenshotMime)
  res.set('Content-Disposition', 'inline')
  res.set('Cache-Control', 'private, no-store')
  res.sendFile(screenshotPath(payment.screenshotPath), (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: { code: 'FILE_NOT_FOUND' } })
  })
})

// A receipt: the Client it was issued to, the Owner, and Admins with the
// subscriptions permission. Anyone else gets 404, so ids reveal nothing.
subscriptionRouter.get('/receipts/:id', authenticate, validate({ params: idParams }), async (req, res) => {
  const receipt = await prisma.receipt.findUnique({ where: { id: req.params.id } })
  const allowed = receipt && (canManageSubscriptions(req.user) || (receipt.clientId !== null && receipt.clientId === req.user.id))
  if (!allowed) throw new HttpError(404, 'RECEIPT_NOT_FOUND')
  res.set('Cache-Control', 'private, no-store')
  res.json({ receipt: serializeReceipt(receipt) })
})
