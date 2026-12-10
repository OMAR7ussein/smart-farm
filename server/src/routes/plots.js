import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { loadFarm, loadPlot } from '../middleware/loaders.js'
import { farmIdParams, idParams, label } from '../validation/common.js'
import { canManageFarmStructure, canSeePlot, hasPlotPermission } from '../auth/permissions.js'
import { activeCycleInclude, serializePlot } from '../serializers.js'
import { syncAll, syncConfig } from '../services/deviceLink.js'
import { audit } from '../services/audit.js'

// Plots.
// - Add / delete, channel and icon: staff only.
// - Name, crop, moisture start-below / target: also the farm's Client and Members with editPlots on that plot.
// - Irrigation mode (manual / automatic / timed), the timed duration and the
//   automatic start-below / target: anyone with controlIrrigation on it.
export const plotsRouter = Router() // authenticated in app.js (domainRouter)

const channel = z.number().int().min(1).max(64) // plot number on the Pi ("plot" in MQTT)
// Automatic mode starts below the threshold and waters up to the target (threshold < target).
const threshold = z.number().int().min(5).max(95)
const mode = z.enum(['MANUAL', 'AUTOMATIC', 'TIMED'])
const durationMinutes = z.number().int().min(1).max(60)
const icon = z.string().regex(/^[a-z0-9-]{1,40}$/)

// Fields each kind of editor may change through PATCH /plots/:id.
const EDIT_FIELDS = ['name', 'crop', 'moistureThreshold', 'moistureTarget']
const STAFF_FIELDS = [...EDIT_FIELDS, 'channel', 'icon']

plotsRouter.get('/farms/:farmId/plots', validate({ params: farmIdParams }), async (req, res) => {
  const farm = await loadFarm(req.user, req.params.farmId)
  const plots = await prisma.plot.findMany({ where: { farmId: farm.id }, include: activeCycleInclude, orderBy: { channel: 'asc' } })
  res.json({ plots: plots.filter((p) => canSeePlot(req.user, p)).map((p) => serializePlot(p, req.user)) })
})

plotsRouter.post(
  '/farms/:farmId/plots',
  validate({
    params: farmIdParams,
    body: z
      .object({
        channel,
        name: label(),
        crop: label(),
        icon: icon.optional(),
        moistureThreshold: threshold.optional(),
        moistureTarget: threshold.optional(),
        irrigationMode: mode.optional(),
        durationMinutes: durationMinutes.optional(),
      })
      .strict(),
  }),
  async (req, res) => {
    if (!canManageFarmStructure(req.user)) throw new HttpError(403, 'FORBIDDEN')
    const farm = await loadFarm(req.user, req.params.farmId)
    assertTargetAbove({ moistureThreshold: 35, moistureTarget: 55 }, req.body)
    await assertChannelFree(farm.id, req.body.channel)
    const plot = await prisma.plot.create({ data: { ...req.body, farmId: farm.id } })
    await audit(req, { action: 'plot.create', farmId: farm.id, entityType: 'plot', entityId: plot.id, details: req.body })
    await syncConfig(farm.id)
    res.status(201).json({ plot: serializePlot(plot, req.user) })
  },
)

plotsRouter.get('/plots/:id', validate({ params: idParams }), async (req, res) => {
  res.json({ plot: serializePlot(await loadPlot(req.user, req.params.id, activeCycleInclude), req.user) })
})

plotsRouter.patch(
  '/plots/:id',
  validate({
    params: idParams,
    body: z
      .object({ name: label(), crop: label(), moistureThreshold: threshold, moistureTarget: threshold, channel, icon })
      .partial()
      .strict(),
  }),
  async (req, res) => {
    const u = req.user
    const before = await loadPlot(u, req.params.id)
    const allowed = canManageFarmStructure(u) ? STAFF_FIELDS : hasPlotPermission(u, before, 'editPlots') ? EDIT_FIELDS : []
    if (!allowed.length) throw new HttpError(403, 'FORBIDDEN')
    if (Object.keys(req.body).some((k) => !allowed.includes(k))) throw new HttpError(403, 'FIELD_NOT_ALLOWED')
    if (req.body.channel !== undefined && req.body.channel !== before.channel) await assertChannelFree(before.farmId, req.body.channel)
    assertTargetAbove(before, req.body)

    const plot = await prisma.plot.update({ where: { id: before.id }, data: req.body })
    const changes = diff(before, plot, Object.keys(req.body))
    if (Object.keys(changes).length) {
      await audit(req, { action: 'plot.update', farmId: plot.farmId, entityType: 'plot', entityId: plot.id, details: { changes } })
    }
    // The channel is part of every schedule sent to the Pi.
    if (changes.channel) await syncAll(plot.farmId)
    else if (changes.moistureThreshold || changes.moistureTarget) await syncConfig(plot.farmId)
    res.json({ plot: serializePlot(plot, u) })
  },
)

plotsRouter.put(
  '/plots/:id/mode',
  validate({
    params: idParams,
    body: z
      .object({
        irrigationMode: mode,
        durationMinutes: durationMinutes.optional(),
        moistureThreshold: threshold.optional(),
        moistureTarget: threshold.optional(),
      })
      .strict(),
  }),
  async (req, res) => {
    const before = await loadPlot(req.user, req.params.id)
    if (!hasPlotPermission(req.user, before, 'controlIrrigation')) throw new HttpError(403, 'FORBIDDEN')
    assertTargetAbove(before, req.body)
    const plot = await prisma.plot.update({ where: { id: before.id }, data: req.body, include: activeCycleInclude })
    const changes = diff(before, plot, Object.keys(req.body))
    if (Object.keys(changes).length) {
      await audit(req, { action: 'plot.mode.update', farmId: plot.farmId, entityType: 'plot', entityId: plot.id, details: { changes } })
    }
    if (changes.irrigationMode || changes.moistureThreshold || changes.moistureTarget) await syncConfig(plot.farmId)
    res.json({ plot: serializePlot(plot, req.user) })
  },
)

plotsRouter.delete('/plots/:id', validate({ params: idParams }), async (req, res) => {
  if (!canManageFarmStructure(req.user)) throw new HttpError(403, 'FORBIDDEN')
  const plot = await loadPlot(req.user, req.params.id)
  await prisma.plot.delete({ where: { id: plot.id } })
  await audit(req, {
    action: 'plot.delete',
    farmId: plot.farmId,
    entityType: 'plot',
    entityId: plot.id,
    details: { name: plot.name, channel: plot.channel },
  })
  // Its schedules were deleted with it.
  await syncAll(plot.farmId)
  res.status(204).end()
})

/** The target must stay above the start-below value, whichever of the two changes. */
function assertTargetAbove(before, body) {
  const below = body.moistureThreshold ?? before.moistureThreshold
  const target = body.moistureTarget ?? before.moistureTarget
  if (target <= below) throw new HttpError(400, 'TARGET_NOT_ABOVE_START')
}

async function assertChannelFree(farmId, ch) {
  const taken = await prisma.plot.findUnique({ where: { farmId_channel: { farmId, channel: ch } }, select: { id: true } })
  if (taken) throw new HttpError(409, 'CHANNEL_TAKEN')
}

function diff(before, after, keys) {
  const out = {}
  for (const k of keys) if (before[k] !== after[k]) out[k] = { from: before[k], to: after[k] }
  return out
}
