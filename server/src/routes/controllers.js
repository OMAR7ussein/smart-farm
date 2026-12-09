import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { authenticate, requireRole } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { idParams, label, uuid } from '../validation/common.js'
import { hashPassword } from '../auth/passwords.js'
import { randomToken } from '../auth/tokens.js'
import { serializeController } from '../serializers.js'
import { clearDevice, syncAll } from '../services/deviceLink.js'
import { audit } from '../services/audit.js'

// Raspberry Pi controllers (staff only). Registering one creates its MQTT
// credentials: the device id (MQTT username, topic prefix sf/{deviceId}/) and
// a random secret (MQTT password) shown ONCE — only its hash is stored. Put
// both in the Pi's config.yaml (device.id / device.secret).
// Linking a controller to a farm is what makes its data count for that farm.
export const controllersRouter = Router()
controllersRouter.use(authenticate, requireRole('OWNER', 'ADMIN'))

// Safe as an MQTT username and topic level (no "/", "+", "#"); "server" is the server's own MQTT account.
const deviceId = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{2,31}$/, 'INVALID_DEVICE_ID')
  .refine((v) => v !== 'server', 'INVALID_DEVICE_ID')

controllersRouter.get('/', async (req, res) => {
  const list = await prisma.controller.findMany({ include: { farm: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' } })
  res.json({ controllers: list.map((c) => ({ ...serializeController(c), farm: c.farm })) })
})

controllersRouter.post(
  '/',
  validate({
    body: z
      .object({ deviceId, name: label().optional(), farmId: uuid.nullable().optional(), simulated: z.boolean().optional() })
      .strict(),
  }),
  async (req, res) => {
    if (await prisma.controller.findUnique({ where: { deviceId: req.body.deviceId }, select: { id: true } })) {
      throw new HttpError(409, 'DEVICE_ID_TAKEN')
    }
    if (req.body.farmId) await assertFarmFree(req.body.farmId)
    const secret = randomToken()
    const controller = await prisma.controller.create({ data: { ...req.body, secretHash: await hashPassword(secret) } })
    await audit(req, {
      action: 'controller.create',
      farmId: controller.farmId,
      entityType: 'controller',
      entityId: controller.id,
      details: { deviceId: controller.deviceId, farmId: controller.farmId },
    })
    if (controller.farmId) {
      await relinkDevices(controller)
      await syncAll(controller.farmId)
    }
    res.status(201).json({ controller: serializeController(controller), secret })
  },
)

controllersRouter.patch(
  '/:id',
  validate({ params: idParams, body: z.object({ name: label(), farmId: uuid.nullable() }).partial().strict() }),
  async (req, res) => {
    const before = await load(req.params.id)
    const linkChanged = 'farmId' in req.body && req.body.farmId !== before.farmId
    if (linkChanged && req.body.farmId) await assertFarmFree(req.body.farmId)

    const controller = await prisma.controller.update({ where: { id: before.id }, data: req.body })
    if (linkChanged) {
      // The old farm's settings and schedules must not keep running on this Pi.
      if (before.farmId) await clearDevice(controller.deviceId)
      await relinkDevices(controller)
      if (controller.farmId) await syncAll(controller.farmId)
      await prisma.controller.update({ where: { id: controller.id }, data: { status: 'OFFLINE' } })
    }
    await audit(req, {
      action: linkChanged ? 'controller.link' : 'controller.update',
      farmId: controller.farmId ?? before.farmId,
      entityType: 'controller',
      entityId: controller.id,
      details: { deviceId: controller.deviceId, ...(linkChanged && { farmId: { from: before.farmId, to: controller.farmId } }), ...(req.body.name && { name: req.body.name }) },
    })
    res.json({ controller: serializeController(await load(controller.id)) })
  },
)

// New MQTT password; the old one stops working once the broker reloads its credentials (step 5).
controllersRouter.post('/:id/rotate-secret', validate({ params: idParams }), async (req, res) => {
  const controller = await load(req.params.id)
  const secret = randomToken()
  await prisma.controller.update({ where: { id: controller.id }, data: { secretHash: await hashPassword(secret) } })
  await audit(req, {
    action: 'controller.secret.rotate',
    farmId: controller.farmId,
    entityType: 'controller',
    entityId: controller.id,
    details: { deviceId: controller.deviceId },
  })
  res.json({ secret })
})

controllersRouter.delete('/:id', validate({ params: idParams }), async (req, res) => {
  const controller = await load(req.params.id)
  await prisma.controller.delete({ where: { id: controller.id } })
  await clearDevice(controller.deviceId)
  await audit(req, {
    action: 'controller.delete',
    farmId: controller.farmId,
    entityType: 'controller',
    entityId: controller.id,
    details: { deviceId: controller.deviceId },
  })
  res.status(204).end()
})

async function load(id) {
  const c = await prisma.controller.findUnique({ where: { id } })
  if (!c) throw new HttpError(404, 'CONTROLLER_NOT_FOUND')
  return c
}

// A farm's components hang off its controller.
async function relinkDevices(controller) {
  await prisma.device.updateMany({ where: { controllerId: controller.id }, data: { controllerId: null } })
  if (controller.farmId) {
    await prisma.device.updateMany({ where: { farmId: controller.farmId }, data: { controllerId: controller.id } })
  }
}

async function assertFarmFree(farmId) {
  const farm = await prisma.farm.findUnique({ where: { id: farmId }, include: { controller: { select: { id: true } } } })
  if (!farm) throw new HttpError(404, 'FARM_NOT_FOUND')
  if (farm.controller) throw new HttpError(409, 'FARM_HAS_CONTROLLER')
}
