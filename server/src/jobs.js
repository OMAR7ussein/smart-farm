import { prisma } from './db.js'
import { logger } from './logger.js'
import { isStaff } from './auth/permissions.js'
import { clientStatus, getBillingSettings } from './services/subscriptions.js'
import { farmSummary } from './services/reports.js'
import { sendSubscriptionExpiredEmail, sendSubscriptionNoticeEmail, sendWeeklyReportEmail } from './services/emails.js'
import { zonedParts } from './services/time.js'

// Background jobs, run inside the API process every hour (one server
// instance). Each one remembers what it already sent in the database, so
// restarts or extra runs never send an email twice.

const DAY = 24 * 60 * 60 * 1000
// The weekly report goes out on Sunday from 08:00, platform time.
const WEEKLY = { weekday: 0, hour: 8, tz: 'Africa/Cairo' }

/** "Ends in N days" once per period, and "expired" once when the website turns read-only. */
export async function runSubscriptionReminders(now = new Date()) {
  const settings = await getBillingSettings()
  const clients = await prisma.user.findMany({ where: { role: 'CLIENT', active: true, passwordHash: { not: null } } })
  let sent = 0
  for (const client of clients) {
    const s = await clientStatus(client, settings, now)
    const end = s.endsAt
    const sub = s.subscription
    if (s.state === 'EXPIRING' && sub.noticeSentForEnd?.getTime() !== end.getTime()) {
      const daysLeft = Math.max(1, Math.ceil((end.getTime() - now.getTime()) / DAY))
      await sendSubscriptionNoticeEmail(client, end, daysLeft)
      await prisma.subscription.update({ where: { id: sub.id }, data: { noticeSentForEnd: end } })
      sent += 1
    }
    if (s.state === 'EXPIRED' && sub.expiredSentForEnd?.getTime() !== end.getTime()) {
      await sendSubscriptionExpiredEmail(client, end)
      await prisma.subscription.update({ where: { id: sub.id }, data: { expiredSentForEnd: end } })
      sent += 1
    }
  }
  return sent
}

/** Is it time for this week's report (Sunday, from 08:00 Cairo)? */
export function weeklyReportDue(now) {
  const p = zonedParts(now, WEEKLY.tz)
  const weekday = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()
  return weekday === WEEKLY.weekday && p.hour >= WEEKLY.hour
}

/**
 * Weekly email to everyone who turned it on: water used, irrigation runs and
 * alerts of the last 7 days, per farm they can see, in their language.
 */
export async function runWeeklyReports(now = new Date(), { force = false } = {}) {
  if (!force && !weeklyReportDue(now)) return 0
  const users = await prisma.user.findMany({
    where: {
      active: true,
      passwordHash: { not: null },
      mustChangePassword: false,
      notificationPrefs: { path: ['weeklyReport'], equals: true },
      OR: [{ weeklyReportSentAt: null }, { weeklyReportSentAt: { lt: new Date(now.getTime() - 6 * DAY) } }],
    },
    include: { plotAccess: true, farm: true },
  })
  let sent = 0
  for (const user of users) {
    const farms = isStaff(user)
      ? await prisma.farm.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' } })
      : user.farm?.active
        ? [user.farm]
        : []
    if (!farms.length) continue
    const summaries = []
    for (const farm of farms) summaries.push({ name: farm.name, summary: await farmSummary(user, farm, 7, now) })
    await sendWeeklyReportEmail(user, summaries, summaries[0].summary.from, now)
    await prisma.user.update({ where: { id: user.id }, data: { weeklyReportSentAt: now } })
    sent += 1
  }
  return sent
}

/** Starts the hourly loop (first run a minute after start-up). Returns a stop function. */
export function startJobs() {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      const reminders = await runSubscriptionReminders()
      const reports = await runWeeklyReports()
      if (reminders || reports) logger.info({ reminders, reports }, 'Background jobs sent emails')
    } catch (err) {
      logger.error({ err }, 'Background job failed')
    } finally {
      running = false
    }
  }
  const first = setTimeout(tick, 60_000)
  const every = setInterval(tick, 60 * 60 * 1000)
  return () => {
    clearTimeout(first)
    clearInterval(every)
  }
}
