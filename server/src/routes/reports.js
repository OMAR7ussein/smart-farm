import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { Prisma } from '../generated/prisma/index.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { loadFarm, loadPlot } from '../middleware/loaders.js'
import { farmIdParams, idParams, reportDays, uuid } from '../validation/common.js'
import { hasPlotPermission } from '../auth/permissions.js'
import { serializeRun } from '../serializers.js'
import { addDays, localDate, zonedToUtc } from '../services/time.js'

// History and reports: irrigation runs, sensor / tank readings for charts,
// and the 7 / 14 / 30-day summary of the Reports page. Per plot, a Member
// needs viewReports; days are counted in the farm's local time.
export const reportsRouter = Router() // authenticated in app.js (domainRouter)

// Chart resolution per period: ~170 points per line at most.
const BUCKET = { 7: '1 hour', 14: '2 hours', 30: '4 hours' }

/** Start of the period: local midnight `days - 1` days ago. */
function periodStart(days, tz, now = new Date()) {
  return zonedToUtc(addDays(localDate(now, tz), -(days - 1)), '00:00', tz)
}

async function reportablePlotIds(user, farmId) {
  const plots = await prisma.plot.findMany({ where: { farmId }, select: { id: true, farmId: true } })
  return plots.filter((p) => hasPlotPermission(user, p, 'viewReports')).map((p) => p.id)
}

reportsRouter.get(
  '/farms/:farmId/runs',
  validate({
    params: farmIdParams,
    query: z.object({
      plotId: uuid.optional(),
      days: reportDays.optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
      before: z.iso.datetime().optional(),
    }),
  }),
  async (req, res) => {
    const farm = await loadFarm(req.user, req.params.farmId)
    const { plotId, days, limit, before } = req.validQuery
    const allowed = await reportablePlotIds(req.user, farm.id)
    if (plotId && !allowed.includes(plotId)) throw new HttpError(404, 'PLOT_NOT_FOUND')
    const runs = await prisma.irrigationRun.findMany({
      where: {
        farmId: farm.id,
        plotId: plotId ?? { in: allowed },
        createdAt: { ...(before && { lt: new Date(before) }), ...(days && { gte: periodStart(days, farm.timezone) }) },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    })
    res.json({ runs: runs.map(serializeRun) })
  },
)

reportsRouter.get(
  '/plots/:id/readings',
  validate({ params: idParams, query: z.object({ days: reportDays.default(7) }) }),
  async (req, res) => {
    const plot = await loadPlot(req.user, req.params.id)
    if (!hasPlotPermission(req.user, plot, 'viewReports')) throw new HttpError(403, 'FORBIDDEN')
    const { days } = req.validQuery
    const from = periodStart(days, plot.farm.timezone)
    const rows = await prisma.$queryRaw`
      SELECT date_bin(${BUCKET[days]}::interval, "recordedAt", TIMESTAMPTZ '2000-01-01') AS t,
             avg("moisture") AS moisture
      FROM "SensorReading"
      WHERE "plotId" = ${plot.id}::uuid AND "recordedAt" >= ${from}
      GROUP BY 1 ORDER BY 1`
    res.json({
      days,
      from,
      bucket: BUCKET[days],
      points: rows.map((r) => ({ t: r.t, moisture: r.moisture === null ? null : round(r.moisture) })),
    })
  },
)

// Tank level history (farm-wide): everyone on the farm.
reportsRouter.get(
  '/farms/:farmId/readings',
  validate({ params: farmIdParams, query: z.object({ days: reportDays.default(7) }) }),
  async (req, res) => {
    const farm = await loadFarm(req.user, req.params.farmId)
    const { days } = req.validQuery
    const from = periodStart(days, farm.timezone)
    const rows = await prisma.$queryRaw`
      SELECT date_bin(${BUCKET[days]}::interval, "recordedAt", TIMESTAMPTZ '2000-01-01') AS t,
             avg("tankPercent") AS "tankPercent", avg("tankLevelCm") AS "tankLevelCm"
      FROM "FarmReading"
      WHERE "farmId" = ${farm.id}::uuid AND "recordedAt" >= ${from}
      GROUP BY 1 ORDER BY 1`
    res.json({
      days,
      from,
      bucket: BUCKET[days],
      points: rows.map((r) => ({ t: r.t, tankPercent: round(r.tankPercent), tankLevelCm: round(r.tankLevelCm) })),
    })
  },
)

reportsRouter.get(
  '/farms/:farmId/reports/summary',
  validate({ params: farmIdParams, query: z.object({ days: reportDays.default(7) }) }),
  async (req, res) => {
    const farm = await loadFarm(req.user, req.params.farmId)
    const { days } = req.validQuery
    const tz = farm.timezone
    const now = new Date()
    const from = periodStart(days, tz, now)
    const plotIds = await reportablePlotIds(req.user, farm.id)

    const perDay = plotIds.length
      ? await prisma.$queryRaw`
          SELECT "plotId", (("startedAt" AT TIME ZONE ${tz})::date)::text AS day,
                 coalesce(sum("deliveredLiters"), 0) AS liters
          FROM "IrrigationRun"
          WHERE "farmId" = ${farm.id}::uuid AND "startedAt" >= ${from}
            AND "plotId" IN (${Prisma.join(plotIds.map((id) => Prisma.sql`${id}::uuid`))})
          GROUP BY 1, 2`
      : []
    const runWhere = { farmId: farm.id, plotId: { in: plotIds }, createdAt: { gte: from } }
    const [runsByStatus, alertsByType] = await Promise.all([
      prisma.irrigationRun.groupBy({ by: ['status'], where: runWhere, _count: { _all: true } }),
      prisma.alert.groupBy({
        by: ['type'],
        where: {
          farmId: farm.id,
          createdAt: { gte: from },
          ...(req.user.role === 'MEMBER' && { OR: [{ plotId: null }, { plotId: { in: plotIds } }] }),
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
    const byPlot = plotIds.map((id) => ({
      plotId: id,
      liters: round(perDay.filter((r) => r.plotId === id).reduce((sum, r) => sum + Number(r.liters), 0)),
    }))
    res.json({
      days,
      from,
      to: now,
      timezone: tz,
      totalLiters: round(daily.reduce((sum, d) => sum + d.liters, 0)),
      daily,
      byPlot,
      runsByStatus: Object.fromEntries(runsByStatus.map((r) => [r.status, r._count._all])),
      alertsByType: Object.fromEntries(alertsByType.map((a) => [a.type, a._count._all])),
    })
  },
)

function round(v) {
  return v === null || v === undefined ? null : Math.round(Number(v) * 100) / 100
}
