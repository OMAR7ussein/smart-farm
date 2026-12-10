import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { loadFarm, loadPlot } from '../middleware/loaders.js'
import { farmIdParams, idParams, reportDays, uuid } from '../validation/common.js'
import { hasPlotPermission } from '../auth/permissions.js'
import { serializeCycle, serializeRun } from '../serializers.js'
import { farmSummary, periodRuns, periodStart, reportablePlots, round } from '../services/reports.js'
import { farmReportWorkbook, runRows, toCsv } from '../services/exports.js'

// History and reports: irrigation runs, sensor / tank readings for charts,
// and the 7 / 14 / 30-day summary of the Reports page. Per plot, a Member
// needs viewReports; days are counted in the farm's local time.
export const reportsRouter = Router() // authenticated in app.js (domainRouter)

// Chart resolution per period: ~170 points per line at most.
const BUCKET = { 7: '1 hour', 14: '2 hours', 30: '4 hours' }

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
    const allowed = (await reportablePlots(req.user, farm.id)).map((p) => p.id)
    if (plotId && !allowed.includes(plotId)) throw new HttpError(404, 'PLOT_NOT_FOUND')
    const where = {
      farmId: farm.id,
      plotId: plotId ?? { in: allowed },
      createdAt: { ...(before && { lt: new Date(before) }), ...(days && { gte: periodStart(days, farm.timezone) }) },
    }
    // History entries, newest first: runs, and each automatic cycle as one
    // entry with its pulses under it (the pulses aren't listed on their own).
    const [runs, cycles] = await Promise.all([
      prisma.irrigationRun.findMany({ where: { ...where, cycleId: null }, orderBy: { createdAt: 'desc' }, take: limit }),
      prisma.autoCycle.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        include: { runs: { orderBy: { createdAt: 'asc' } } },
      }),
    ])
    const entries = [...runs.map(serializeRun), ...cycles.map(serializeCycle)]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
    res.json({ runs: entries })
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
    res.json(await farmSummary(req.user, farm, req.validQuery.days))
  },
)

// Download for the Reports page: CSV = irrigation history; Excel = water per
// day + irrigation history. Same data and permissions as the summary. (PDF is
// the browser's print of the report page.)
reportsRouter.get(
  '/farms/:farmId/reports/export',
  validate({
    params: farmIdParams,
    query: z.object({ days: reportDays.default(7), format: z.enum(['csv', 'xlsx']).default('csv') }),
  }),
  async (req, res) => {
    const farm = await loadFarm(req.user, req.params.farmId)
    const { days, format } = req.validQuery
    const now = new Date()
    const { plots, runs } = await periodRuns(req.user, farm, days, now)
    const name = `smart-farm-report-${days}d-${now.toISOString().slice(0, 10)}`
    if (format === 'csv') {
      const { header, rows } = runRows(runs, plots, farm.timezone, req.user.language)
      res.set('Content-Type', 'text/csv; charset=utf-8')
      res.set('Content-Disposition', `attachment; filename="${name}.csv"`)
      return res.send(toCsv(header, rows))
    }
    const summary = await farmSummary(req.user, farm, days, now)
    const buffer = await farmReportWorkbook({ summary, plots, runs, language: req.user.language })
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.set('Content-Disposition', `attachment; filename="${name}.xlsx"`)
    res.send(Buffer.from(buffer))
  },
)
