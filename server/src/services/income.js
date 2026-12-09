import ExcelJS from 'exceljs'
import { prisma } from '../db.js'
import { reportTexts } from '../i18n/reports.js'
import { clientStatus, getBillingSettings } from './subscriptions.js'
import { addDays, localDate, zonedToUtc } from './time.js'
import { safeCell, style } from './exports.js'

// The Owner's income report: approved payments in a date range (by the day
// they were approved, in the platform time zone), per month and per method,
// plus how many Clients are in each subscription state right now.
// JSON for the screen / print page, Excel for download.

const TZ = 'Africa/Cairo'
const money = (n) => Math.round(n * 100) / 100

export async function incomeReport({ from, to }, now = new Date()) {
  const toDay = to ?? localDate(now, TZ)
  // Default: the current month and the 11 before it.
  const fromDay = from ?? `${shiftMonth(toDay, -11)}-01`
  const start = zonedToUtc(fromDay, '00:00', TZ)
  const end = zonedToUtc(addDays(toDay, 1), '00:00', TZ)

  const payments = await prisma.payment.findMany({
    where: { status: 'APPROVED', reviewedAt: { gte: start, lt: end } },
    include: { discount: true, subscription: { include: { client: { include: { farm: { select: { name: true } } } } } } },
    orderBy: { reviewedAt: 'asc' },
  })
  const [pendingCount, rejectedCount] = await Promise.all([
    prisma.payment.count({ where: { status: 'PENDING' } }),
    prisma.payment.count({ where: { status: 'REJECTED', reviewedAt: { gte: start, lt: end } } }),
  ])

  const byMonth = {}
  const byMethod = {}
  for (const p of payments) {
    const month = localDate(p.reviewedAt, TZ).slice(0, 7)
    const amount = Number(p.amount)
    byMonth[month] ??= { month, count: 0, amount: 0 }
    byMonth[month].count += 1
    byMonth[month].amount = money(byMonth[month].amount + amount)
    byMethod[p.method] ??= { count: 0, amount: 0 }
    byMethod[p.method].count += 1
    byMethod[p.method].amount = money(byMethod[p.method].amount + amount)
  }

  const settings = await getBillingSettings()
  const clients = await prisma.user.findMany({ where: { role: 'CLIENT' }, select: { id: true, createdAt: true } })
  const states = { TRIAL: 0, ACTIVE: 0, EXPIRING: 0, GRACE: 0, EXPIRED: 0 }
  for (const c of clients) states[(await clientStatus(c, settings, now)).state] += 1

  return {
    from: fromDay,
    to: toDay,
    currency: 'EGP',
    totals: {
      approvedCount: payments.length,
      approvedAmount: money(payments.reduce((s, p) => s + Number(p.amount), 0)),
      pendingCount,
      rejectedCount,
    },
    byMonth: Object.values(byMonth),
    byMethod,
    clients: states,
    payments: payments.map((p) => ({
      id: p.id,
      reviewedAt: p.reviewedAt,
      client: p.subscription.client.name,
      email: p.subscription.client.email,
      farm: p.subscription.client.farm?.name ?? null,
      method: p.method,
      amount: p.amount.toFixed(2),
      currency: p.currency,
      reference: p.reference,
      discount: p.discount ? (p.discount.code ?? (p.discount.percentOff ? `${p.discount.percentOff}%` : p.discount.amountOff.toFixed(2))) : null,
      periodStart: p.periodStart,
      periodEnd: p.periodEnd,
    })),
  }
}

function shiftMonth(day, n) {
  const [y, m] = day.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

export async function incomeWorkbook(report, language) {
  const L = reportTexts[language] ?? reportTexts.AR
  const C = L.columns
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Smart Farm'
  const views = [{ rightToLeft: language !== 'EN' }]

  const summary = wb.addWorksheet(L.sheetSummary, { views })
  summary.addRow([C.month, C.count, C.amount, C.currency])
  for (const m of report.byMonth) summary.addRow([m.month, m.count, m.amount, report.currency])
  summary.addRow([C.totalRow, report.totals.approvedCount, report.totals.approvedAmount, report.currency])
  style(summary)

  const list = wb.addWorksheet(L.sheetPayments, { views })
  list.addRow([C.reviewedAt, C.client, C.email, C.farm, C.method, C.amount, C.currency, C.reference, C.discount, C.periodStart, C.periodEnd])
  const day = (d) => (d ? localDate(d, TZ) : '')
  for (const p of report.payments) {
    list.addRow(
      [day(p.reviewedAt), p.client, p.email, p.farm, L.method[p.method], Number(p.amount), p.currency, p.reference, p.discount, day(p.periodStart), day(p.periodEnd)].map(safeCell),
    )
  }
  style(list)
  return wb.xlsx.writeBuffer()
}
