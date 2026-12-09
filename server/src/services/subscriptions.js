import { prisma } from '../db.js'
import { HttpError } from '../middleware/errors.js'
import { isStaff } from '../auth/permissions.js'

// Platform subscriptions (manual payments). Every rule about time lives here:
//
// - Each Client has one subscription. It starts with a free trial
//   (trialDays from the account's creation; the Owner / a permitted Admin can
//   extend or change it). Approved payments extend paidUntil by one month.
// - The subscription ends at max(freeUntil, paidUntil):
//     ACTIVE / TRIAL  → more than noticeDays left
//     EXPIRING        → within noticeDays of the end (reminder email)
//     GRACE           → ended less than graceDays ago (still fully usable)
//     EXPIRED         → after that: the website is read-only for the Client and
//                       their Members, except while a payment screenshot sent
//                       in the last reviewHoldHours is waiting for review.
// - Read-only never touches the Pi: schedules and automatic irrigation keep
//   running, and stopping irrigation stays allowed.
// Nothing about prices or periods is hard-coded: the numbers below are only
// defaults for the Owner-editable PlatformSetting rows.

const DAY = 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000

export const SETTING_KEYS = {
  instapay: 'payment.instapay',
  vodafoneCash: 'payment.vodafoneCash',
  trialDays: 'subscription.trialDays',
  noticeDays: 'subscription.noticeDays',
  graceDays: 'subscription.graceDays',
  reviewHoldHours: 'subscription.reviewHoldHours',
}

const DEFAULTS = { instapay: '', vodafoneCash: '', trialDays: 7, noticeDays: 5, graceDays: 2, reviewHoldHours: 48 }

/** Billing settings with defaults filled in: { instapay, vodafoneCash, trialDays, noticeDays, graceDays, reviewHoldHours }. */
export async function getBillingSettings() {
  const rows = await prisma.platformSetting.findMany({ where: { key: { in: Object.values(SETTING_KEYS) } } })
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r.value]))
  return Object.fromEntries(Object.entries(SETTING_KEYS).map(([name, key]) => [name, byKey[key] ?? DEFAULTS[name]]))
}

export async function saveBillingSettings(values, userId) {
  await prisma.$transaction(
    Object.entries(values).map(([name, value]) =>
      prisma.platformSetting.upsert({
        where: { key: SETTING_KEYS[name] },
        create: { key: SETTING_KEYS[name], value, updatedById: userId },
        update: { value, updatedById: userId },
      }),
    ),
  )
}

/** The Client's subscription, created on first use with the free trial counted from the account's creation. */
export async function getOrCreateSubscription(client, settings) {
  const existing = await prisma.subscription.findUnique({ where: { clientId: client.id } })
  if (existing) return existing
  const freeUntil = new Date(client.createdAt.getTime() + settings.trialDays * DAY)
  return prisma.subscription.upsert({ where: { clientId: client.id }, create: { clientId: client.id, freeUntil }, update: {} })
}

/** When the subscription ends: the later of the free period and the paid period. */
export function subscriptionEnd(sub) {
  const times = [sub.freeUntil, sub.paidUntil].filter(Boolean).map((d) => d.getTime())
  return times.length ? new Date(Math.max(...times)) : new Date(0)
}

/**
 * Pure status calculation. `pendingSince` is when the oldest pending
 * payment was sent (or null).
 */
export function computeStatus(sub, settings, pendingSince, now = new Date()) {
  const endsAt = subscriptionEnd(sub)
  const end = endsAt.getTime()
  const t = now.getTime()
  const onTrial = !sub.paidUntil || (sub.freeUntil && sub.freeUntil > sub.paidUntil)
  let state
  if (t < end - settings.noticeDays * DAY) state = onTrial ? 'TRIAL' : 'ACTIVE'
  else if (t < end) state = 'EXPIRING'
  else if (t < end + settings.graceDays * DAY) state = 'GRACE'
  else state = 'EXPIRED'

  const holdUntil = pendingSince ? new Date(pendingSince.getTime() + settings.reviewHoldHours * HOUR) : null
  const reviewHold = state === 'EXPIRED' && holdUntil !== null && t < holdUntil.getTime()
  return {
    state,
    onTrial: Boolean(onTrial),
    endsAt,
    graceEndsAt: new Date(end + settings.graceDays * DAY),
    readOnly: state === 'EXPIRED' && !reviewHold,
    reviewHoldUntil: reviewHold ? holdUntil : null,
  }
}

/** Status of one Client (loads the subscription and any pending payment). */
export async function clientStatus(client, settings, now = new Date()) {
  const settingsNow = settings ?? (await getBillingSettings())
  const sub = await getOrCreateSubscription(client, settingsNow)
  const pending = await prisma.payment.findFirst({
    where: { subscriptionId: sub.id, status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  })
  return { subscription: sub, ...computeStatus(sub, settingsNow, pending?.createdAt ?? null, now) }
}

/**
 * Is this farm read-only for its Client and Members? Only when every Client
 * of the farm is past the grace period (a farm with no Client is managed by
 * staff and never read-only).
 */
export async function farmIsReadOnly(farmId, now = new Date()) {
  const clients = await prisma.user.findMany({ where: { farmId, role: 'CLIENT' }, select: { id: true, createdAt: true } })
  if (!clients.length) return false
  const settings = await getBillingSettings()
  for (const c of clients) {
    if (!(await clientStatus(c, settings, now)).readOnly) return false
  }
  return true
}

/** Throws 403 SUBSCRIPTION_EXPIRED when the user's farm is read-only. Staff are never blocked. */
export async function assertWritable(user) {
  if (!user || isStaff(user) || !user.farmId) return
  if (await farmIsReadOnly(user.farmId)) throw new HttpError(403, 'SUBSCRIPTION_EXPIRED')
}

/** Adds one calendar month (31 Jan → 28/29 Feb). */
export function addMonth(date) {
  const d = new Date(date)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + 1)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, last))
  return d
}

/**
 * The month an approved payment covers: paying before the subscription ends
 * adds a month to the current end; paying after it ended counts from the
 * day the payment was sent.
 */
export function paymentPeriod(sub, paymentSentAt) {
  const end = subscriptionEnd(sub)
  const start = end > paymentSentAt ? end : paymentSentAt
  return { periodStart: start, periodEnd: addMonth(start) }
}

/** A discount that can be used right now (status, expiry, uses left). */
export function discountUsable(d, now = new Date()) {
  return (
    d.status === 'ACTIVE' && (!d.validUntil || d.validUntil > now) && (d.maxUses === null || d.maxUses === undefined || d.usedCount < d.maxUses)
  )
}
