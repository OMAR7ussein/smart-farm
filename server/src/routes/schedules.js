import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { loadFarm, loadPlot } from '../middleware/loaders.js'
import { farmIdParams, idParams, liters, uuid } from '../validation/common.js'
import { hasPlotPermission } from '../auth/permissions.js'
import { serializeSchedule } from '../serializers.js'
import { dateOnly, localDate, zonedToUtc } from '../services/time.js'
import { syncSchedules } from '../services/deviceLink.js'
import { audit } from '../services/audit.js'

// Scheduled irrigation ("Scheduled" section of Irrigation Control). Same
// permission as starting irrigation by hand: controlIrrigation on the plot.
// Stored here, sent to the Pi as the full retained list after every change,
// and run by the Pi in the farm's local time (Africa/Cairo), even when the
// server is down. Overlapping schedules run one after the other on the Pi;
// the farm's max run time and the empty-tank check apply to every run.
export const schedulesRouter = Router() // authenticated in app.js (domainRouter)

// Keeps the retained MQTT message small.
const MAX_PER_FARM = 100

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'INVALID_TIME')
const day = z.iso.date()
const fields = {
  plotId: uuid,
  startTime: time,
  liters,
  repeat: z.enum(['ONCE', 'DAILY', 'WEEKLY']),
  onceDate: day.nullable(),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  startDate: day.nullable(),
  endDate: day.nullable(),
  paused: z.boolean(),
}

schedulesRouter.get('/farms/:farmId/schedules', validate({ params: farmIdParams }), async (req, res) => {
  const farm = await loadFarm(req.user, req.params.farmId)
  const rows = await prisma.schedule.findMany({ where: { farmId: farm.id }, orderBy: [{ startTime: 'asc' }, { createdAt: 'asc' }] })
  const now = new Date()
  const visible = rows.filter((s) => hasPlotPermission(req.user, { id: s.plotId, farmId: farm.id }, 'controlIrrigation'))
  res.json({ schedules: visible.map((s) => serializeSchedule(s, farm.timezone, now)) })
})

schedulesRouter.post(
  '/farms/:farmId/schedules',
  validate({
    params: farmIdParams,
    body: z
      .object({ ...fields, onceDate: fields.onceDate.optional(), weekdays: fields.weekdays.optional(), startDate: fields.startDate.optional(), endDate: fields.endDate.optional(), paused: fields.paused.optional() })
      .strict(),
  }),
  async (req, res) => {
    const farm = await loadFarm(req.user, req.params.farmId)
    const plot = await controllablePlot(req.user, req.body.plotId, farm.id)
    if ((await prisma.schedule.count({ where: { farmId: farm.id } })) >= MAX_PER_FARM) {
      throw new HttpError(409, 'TOO_MANY_SCHEDULES', { max: MAX_PER_FARM })
    }
    const data = normalise({}, req.body, farm.timezone)
    const schedule = await prisma.schedule.create({
      data: { ...data, farmId: farm.id, plotId: plot.id, createdById: req.user.id, updatedById: req.user.id },
    })
    await audit(req, {
      action: 'schedule.create',
      farmId: farm.id,
      entityType: 'schedule',
      entityId: schedule.id,
      details: { plot: plot.channel, ...req.body },
    })
    await syncSchedules(farm.id)
    res.status(201).json({ schedule: serializeSchedule(schedule, farm.timezone) })
  },
)

schedulesRouter.patch(
  '/schedules/:id',
  validate({ params: idParams, body: z.object(fields).partial().strict() }),
  async (req, res) => {
    const { schedule: before, farm } = await loadSchedule(req)
    if (req.body.plotId && req.body.plotId !== before.plotId) await controllablePlot(req.user, req.body.plotId, farm.id)
    const data = normalise(before, req.body, farm.timezone)
    const schedule = await prisma.schedule.update({ where: { id: before.id }, data: { ...data, updatedById: req.user.id } })

    const keys = Object.keys(req.body)
    const onlyPause = keys.length === 1 && keys[0] === 'paused'
    await audit(req, {
      action: onlyPause ? (schedule.paused ? 'schedule.pause' : 'schedule.resume') : 'schedule.update',
      farmId: farm.id,
      entityType: 'schedule',
      entityId: schedule.id,
      details: req.body,
    })
    await syncSchedules(farm.id)
    res.json({ schedule: serializeSchedule(schedule, farm.timezone) })
  },
)

schedulesRouter.delete('/schedules/:id', validate({ params: idParams }), async (req, res) => {
  const { schedule, farm } = await loadSchedule(req)
  await prisma.schedule.delete({ where: { id: schedule.id } })
  await audit(req, {
    action: 'schedule.delete',
    farmId: farm.id,
    entityType: 'schedule',
    entityId: schedule.id,
    details: { plotId: schedule.plotId, startTime: schedule.startTime, repeat: schedule.repeat },
  })
  await syncSchedules(farm.id)
  res.status(204).end()
})

async function loadSchedule(req) {
  const schedule = await prisma.schedule.findUnique({ where: { id: req.params.id }, include: { farm: true } })
  if (!schedule || !hasPlotPermission(req.user, { id: schedule.plotId, farmId: schedule.farmId }, 'controlIrrigation')) {
    throw new HttpError(404, 'SCHEDULE_NOT_FOUND')
  }
  return { schedule, farm: schedule.farm }
}

async function controllablePlot(user, plotId, farmId) {
  const plot = await loadPlot(user, plotId).catch(() => null)
  if (!plot || plot.farmId !== farmId) throw new HttpError(400, 'PLOT_NOT_IN_FARM')
  if (!hasPlotPermission(user, plot, 'controlIrrigation')) throw new HttpError(403, 'FORBIDDEN')
  return plot
}

/**
 * Merges a create/update body over the stored schedule and checks the result
 * as a whole. Fields that don't apply to the repeat type must not be sent;
 * stored ones that no longer apply (after changing the repeat) are cleared.
 * Returns the columns to write.
 */
function normalise(stored, body, tz) {
  const cur = {
    startTime: stored.startTime,
    liters: stored.liters,
    repeat: stored.repeat,
    onceDate: dateOnly(stored.onceDate),
    weekdays: stored.weekdays ?? [],
    startDate: dateOnly(stored.startDate),
    endDate: dateOnly(stored.endDate),
    paused: stored.paused ?? false,
  }
  const s = { ...cur, ...body }
  const sent = (k) => body[k] !== undefined && body[k] !== null && !(Array.isArray(body[k]) && body[k].length === 0)
  const notFor = (keys) => {
    for (const k of keys) {
      if (sent(k)) throw new HttpError(400, 'FIELD_NOT_ALLOWED_FOR_REPEAT', { field: k })
      s[k] = k === 'weekdays' ? [] : null
    }
  }

  if (s.repeat === 'ONCE') {
    notFor(['weekdays', 'startDate', 'endDate'])
    if (!s.onceDate) throw new HttpError(400, 'DATE_REQUIRED')
  } else {
    notFor(['onceDate'])
    if (s.repeat === 'DAILY') notFor(['weekdays'])
    if (s.repeat === 'WEEKLY') {
      if (!s.weekdays.length) throw new HttpError(400, 'WEEKDAYS_REQUIRED')
      if (new Set(s.weekdays).size !== s.weekdays.length) throw new HttpError(400, 'DUPLICATE_WEEKDAY')
    }
    if (s.startDate && s.endDate && s.endDate < s.startDate) throw new HttpError(400, 'END_BEFORE_START')
  }

  // Only when the timing itself changes, so pausing an old schedule still works.
  const timingChanged = ['repeat', 'onceDate', 'startTime', 'endDate'].some((k) => k in body)
  if (timingChanged) {
    const now = new Date()
    if (s.repeat === 'ONCE' && zonedToUtc(s.onceDate, s.startTime, tz) < now) throw new HttpError(400, 'SCHEDULE_IN_PAST')
    if (s.repeat !== 'ONCE' && s.endDate && s.endDate < localDate(now, tz)) throw new HttpError(400, 'SCHEDULE_IN_PAST')
  }

  const toDate = (d) => (d ? new Date(`${d}T00:00:00Z`) : null)
  return {
    ...(body.plotId && { plotId: body.plotId }),
    startTime: s.startTime,
    liters: s.liters,
    repeat: s.repeat,
    onceDate: toDate(s.onceDate),
    weekdays: [...s.weekdays].sort((a, b) => a - b),
    startDate: toDate(s.startDate),
    endDate: toDate(s.endDate),
    paused: s.paused,
  }
}
