import { prisma } from '../db.js'
import { Prisma } from '../generated/prisma/index.js'
import { hasPlotPermission } from '../auth/permissions.js'
import { addDays, localDate, zonedToUtc } from './time.js'

// Report numbers shared by the Reports page, the CSV / Excel exports and the
// weekly email, so all of them always agree. Days are the farm's local days.

/** Start of a period: local midnight `days - 1` days ago. */
export function periodStart(days, tz, now = new Date()) {
  return zonedToUtc(addDays(localDate(now, tz), -(days - 1)), '00:00', tz)
}

/** Plots of the farm whose reports this user may see (viewReports). */
export async function reportablePlots(user, farmId) {
  const plots = await prisma.plot.findMany({
    where: { farmId },
    select: { id: true, farmId: true, channel: true, name: true },
    orderBy: { channel: 'asc' },
  })
  return plots.filter((p) => hasPlotPermission(user, p, 'viewReports'))
}

export function round(v) {
  return v === null || v === undefined ? null : Math.round(Number(v) * 100) / 100
}

/** Water per day and per plot, runs by status, alerts by type, for the last `days` days. */
export async function farmSummary(user, farm, days, now = new Date()) {
  const tz = farm.timezone
  const from = periodStart(days, tz, now)
  const plots = await reportablePlots(user, farm.id)
  const plotIds = plots.map((p) => p.id)

  const perDay = plotIds.length
    ? await prisma.$queryRaw`
        SELECT "plotId", (("startedAt" AT TIME ZONE ${tz})::date)::text AS day,
               coalesce(sum("deliveredLiters"), 0) AS liters
        FROM "IrrigationRun"
        WHERE "farmId" = ${farm.id}::uuid AND "startedAt" >= ${from} AND "startedAt" <= ${now}
          AND "plotId" IN (${Prisma.join(plotIds.map((id) => Prisma.sql`${id}::uuid`))})
        GROUP BY 1, 2`
    : []
  const [runsByStatus, alertsByType] = await Promise.all([
    prisma.irrigationRun.groupBy({
      by: ['status'],
      where: { farmId: farm.id, plotId: { in: plotIds }, createdAt: { gte: from, lte: now } },
      _count: { _all: true },
    }),
    prisma.alert.groupBy({
      by: ['type'],
      where: {
        farmId: farm.id,
        createdAt: { gte: from, lte: now },
        ...(user.role === 'MEMBER' && { OR: [{ plotId: null }, { plotId: { in: plotIds } }] }),
      },
      _count: { _all: true },
    }),
  ])

  const daily = []
  for (let i = 0; i < days; i += 1) {
    const date = addDays(localDate(from, tz), i)
    const rows = perDay.filter((r) => r.day === date)
    daily.push({
      date,
      liters: round(rows.reduce((sum, r) => sum + Number(r.liters), 0)),
      byPlot: Object.fromEntries(rows.map((r) => [r.plotId, round(Number(r.liters))])),
    })
  }
  const byPlot = plots.map((p) => ({
    plotId: p.id,
    channel: p.channel,
    name: p.name,
    liters: round(perDay.filter((r) => r.plotId === p.id).reduce((sum, r) => sum + Number(r.liters), 0)),
  }))
  return {
    days,
    from,
    to: now,
    timezone: tz,
    totalLiters: round(daily.reduce((sum, d) => sum + d.liters, 0)),
    daily,
    byPlot,
    runsByStatus: Object.fromEntries(runsByStatus.map((r) => [r.status, r._count._all])),
    alertsByType: Object.fromEntries(alertsByType.map((a) => [a.type, a._count._all])),
  }
}

/** Every run of the period on the user's reportable plots (for exports), oldest first. */
export async function periodRuns(user, farm, days, now = new Date(), max = 10000) {
  const plots = await reportablePlots(user, farm.id)
  const runs = await prisma.irrigationRun.findMany({
    where: { farmId: farm.id, plotId: { in: plots.map((p) => p.id) }, createdAt: { gte: periodStart(days, farm.timezone, now), lte: now } },
    orderBy: { createdAt: 'asc' },
    take: max,
  })
  return { plots, runs }
}
