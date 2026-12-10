import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { prisma } from '../db.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { loadFarm, loadPlot } from '../middleware/loaders.js'
import { farmIdParams, idParams, liters } from '../validation/common.js'
import { canControlWholeFarm, hasPlotPermission } from '../auth/permissions.js'
import { serializeCommand } from '../serializers.js'
import { sendCommand } from '../services/deviceLink.js'
import { audit } from '../services/audit.js'

// Irrigation commands to the farm's Pi (MQTT `cmd`, pi/docs/MQTT.md).
// The Pi answers on `ack` and reports the run on `event`; both update the
// command / run history in step 5. Every command is recorded in the audit log.
//
// - start / stop one plot: controlIrrigation on that plot. On a plot in
//   automatic mode "start" is auto-now: an automatic cycle right away, in
//   pulses up to the plot's target moisture (no amount / duration).
// - stop all / sync: staff and the farm's Client.
export const irrigationRouter = Router() // authenticated in app.js (domainRouter)

irrigationRouter.post(
  '/plots/:id/irrigation/start',
  validate({
    params: idParams,
    // Neither: run until "stop" (the Pi still stops at max_run_s). Both is ambiguous.
    body: z
      .object({ liters: liters.optional(), durationS: z.number().int().min(1).optional() })
      .strict()
      .refine((b) => b.liters === undefined || b.durationS === undefined, 'LITERS_OR_DURATION'),
  }),
  async (req, res) => {
    const plot = await loadPlot(req.user, req.params.id)
    if (!hasPlotPermission(req.user, plot, 'controlIrrigation')) throw new HttpError(403, 'FORBIDDEN')
    if (req.body.durationS !== undefined && req.body.durationS > plot.farm.maxRunS) {
      throw new HttpError(400, 'DURATION_TOO_LONG', { maxRunS: plot.farm.maxRunS })
    }
    const command = await issue(req, plot.farmId, {
      type: 'START',
      plot,
      fields: {
        ...(req.body.liters !== undefined && { liters: req.body.liters }),
        ...(req.body.durationS !== undefined && { duration_s: req.body.durationS }),
      },
      requireOnline: true,
    })
    res.status(202).json({ command })
  },
)

irrigationRouter.post('/plots/:id/irrigation/auto-now', validate({ params: idParams }), async (req, res) => {
  const plot = await loadPlot(req.user, req.params.id)
  if (!hasPlotPermission(req.user, plot, 'controlIrrigation')) throw new HttpError(403, 'FORBIDDEN')
  if (plot.irrigationMode !== 'AUTOMATIC') throw new HttpError(409, 'NOT_AUTOMATIC')
  const command = await issue(req, plot.farmId, { type: 'AUTO_NOW', plot, requireOnline: true })
  res.status(202).json({ command })
})

irrigationRouter.post('/plots/:id/irrigation/stop', validate({ params: idParams }), async (req, res) => {
  const plot = await loadPlot(req.user, req.params.id)
  if (!hasPlotPermission(req.user, plot, 'controlIrrigation')) throw new HttpError(403, 'FORBIDDEN')
  res.status(202).json({ command: await issue(req, plot.farmId, { type: 'STOP', plot }) })
})

irrigationRouter.post('/farms/:farmId/irrigation/stop-all', validate({ params: farmIdParams }), async (req, res) => {
  const farm = await loadFarm(req.user, req.params.farmId)
  if (!canControlWholeFarm(req.user, farm.id)) throw new HttpError(403, 'FORBIDDEN')
  res.status(202).json({ command: await issue(req, farm.id, { type: 'STOP_ALL' }) })
})

// Asks the Pi to re-send its status and telemetry now.
irrigationRouter.post('/farms/:farmId/irrigation/sync', validate({ params: farmIdParams }), async (req, res) => {
  const farm = await loadFarm(req.user, req.params.farmId)
  if (!canControlWholeFarm(req.user, farm.id)) throw new HttpError(403, 'FORBIDDEN')
  res.status(202).json({ command: await issue(req, farm.id, { type: 'SYNC' }) })
})

const PI_TYPE = { START: 'start', AUTO_NOW: 'auto_now', STOP: 'stop', STOP_ALL: 'stop_all', SYNC: 'sync' }

/**
 * Records and publishes one command. A start needs the controller online
 * (a start queued for hours on an offline Pi would water at a random later
 * time); stop / stop all / sync are sent anyway, they are always safe.
 */
async function issue(req, farmId, { type, plot = null, fields = {}, requireOnline = false }) {
  const controller = await prisma.controller.findUnique({ where: { farmId } })
  if (!controller) throw new HttpError(409, 'NO_CONTROLLER')
  if (requireOnline && controller.status !== 'ONLINE') throw new HttpError(409, 'CONTROLLER_OFFLINE')

  const id = randomUUID()
  const payload = {
    cmd_id: id,
    type: PI_TYPE[type],
    ...(plot && { plot: plot.channel }),
    ...fields,
    ...((type === 'START' || type === 'AUTO_NOW') && { meta: { user_id: req.user.id } }),
  }
  let command = await prisma.irrigationCommand.create({
    data: { id, farmId, plotId: plot?.id ?? null, type, payload, issuedById: req.user.id },
  })
  const sent = await sendCommand(controller.deviceId, payload)
  if (!sent) {
    command = await prisma.irrigationCommand.update({ where: { id }, data: { status: 'EXPIRED', error: 'not_sent' } })
  }
  await audit(req, {
    action: `irrigation.${PI_TYPE[type]}`,
    farmId,
    entityType: plot ? 'plot' : 'farm',
    entityId: plot?.id ?? farmId,
    details: { commandId: id, ...(plot && { plot: plot.channel }), ...fields },
  })
  if (!sent) throw new HttpError(503, 'DEVICE_LINK_UNAVAILABLE', { commandId: id })
  return serializeCommand(command)
}
