import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { loadFarm } from '../middleware/loaders.js'
import { farmIdParams, idParams, label, uuid } from '../validation/common.js'
import { canManageFarmStructure, canViewDevices } from '../auth/permissions.js'
import { serializeDevice } from '../serializers.js'
import { audit } from '../services/audit.js'

// Components wired to a farm's controller (ADCs, sensors, valves, pump).
// Seen by staff, the farm's Client and Members with viewDevices; added,
// changed and removed by staff only. Their status comes from the Pi (step 5).
export const devicesRouter = Router() // authenticated in app.js (domainRouter)

const key = z.string().regex(/^[a-z0-9-]{1,40}$/, 'INVALID_DEVICE_KEY')
const type = z.enum(['ADC', 'SENSOR', 'ACTUATOR'])

devicesRouter.get('/farms/:farmId/devices', validate({ params: farmIdParams }), async (req, res) => {
  const farm = await loadFarm(req.user, req.params.farmId)
  if (!canViewDevices(req.user, farm.id)) throw new HttpError(403, 'FORBIDDEN')
  const devices = await prisma.device.findMany({ where: { farmId: farm.id }, orderBy: { key: 'asc' } })
  res.json({ devices: devices.map(serializeDevice) })
})

devicesRouter.post(
  '/farms/:farmId/devices',
  validate({
    params: farmIdParams,
    body: z.object({ name: label(), type, key, plotId: uuid.nullable().optional() }).strict(),
  }),
  async (req, res) => {
    if (!canManageFarmStructure(req.user)) throw new HttpError(403, 'FORBIDDEN')
    const farm = await loadFarm(req.user, req.params.farmId, { include: { controller: { select: { id: true } } } })
    await checkRefs(farm.id, req.body)
    await assertKeyFree(farm.id, req.body.key)
    const device = await prisma.device.create({ data: { ...req.body, farmId: farm.id, controllerId: farm.controller?.id ?? null } })
    await audit(req, { action: 'device.create', farmId: farm.id, entityType: 'device', entityId: device.id, details: req.body })
    res.status(201).json({ device: serializeDevice(device) })
  },
)

devicesRouter.patch(
  '/devices/:id',
  validate({ params: idParams, body: z.object({ name: label(), type, key, plotId: uuid.nullable() }).partial().strict() }),
  async (req, res) => {
    if (!canManageFarmStructure(req.user)) throw new HttpError(403, 'FORBIDDEN')
    const before = await load(req.params.id)
    await checkRefs(before.farmId, req.body)
    if (req.body.key && req.body.key !== before.key) await assertKeyFree(before.farmId, req.body.key)
    const device = await prisma.device.update({ where: { id: before.id }, data: req.body })
    await audit(req, { action: 'device.update', farmId: device.farmId, entityType: 'device', entityId: device.id, details: req.body })
    res.json({ device: serializeDevice(device) })
  },
)

devicesRouter.delete('/devices/:id', validate({ params: idParams }), async (req, res) => {
  if (!canManageFarmStructure(req.user)) throw new HttpError(403, 'FORBIDDEN')
  const device = await load(req.params.id)
  await prisma.device.delete({ where: { id: device.id } })
  await audit(req, {
    action: 'device.delete',
    farmId: device.farmId,
    entityType: 'device',
    entityId: device.id,
    details: { key: device.key, name: device.name },
  })
  res.status(204).end()
})

async function load(id) {
  const d = await prisma.device.findUnique({ where: { id } })
  if (!d) throw new HttpError(404, 'DEVICE_NOT_FOUND')
  return d
}

async function checkRefs(farmId, { plotId }) {
  if (plotId && !(await prisma.plot.count({ where: { id: plotId, farmId } }))) throw new HttpError(400, 'PLOT_NOT_IN_FARM')
}

async function assertKeyFree(farmId, k) {
  if (await prisma.device.findUnique({ where: { farmId_key: { farmId, key: k } }, select: { id: true } })) {
    throw new HttpError(409, 'DEVICE_KEY_TAKEN')
  }
}
