import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { loadFarm } from '../middleware/loaders.js'
import { farmIdParams, label } from '../validation/common.js'
import { canEditFarmSettings, canManageFarmStructure, isStaff } from '../auth/permissions.js'
import { serializeFarm } from '../serializers.js'
import { isTimeZone } from '../services/time.js'
import { clearDevice, syncConfig } from '../services/deviceLink.js'
import { audit } from '../services/audit.js'

// Farms. Staff create / delete farms and see all of them; a Client or Member
// sees only their own farm. Farm settings (name, location, max run time) can
// also be changed by the farm's Client.
export const farmsRouter = Router() // authenticated in app.js (domainRouter)

const include = { controller: true, _count: { select: { plots: true } } }

// The Pi rejects durations above max_run_s; 10 s … 1 hour covers the maquette and a real farm.
const maxRunS = z.number().int().min(10).max(3600)
const timezone = z.string().max(64).refine(isTimeZone, 'INVALID_TIMEZONE')

farmsRouter.get('/', async (req, res) => {
  const u = req.user
  const where = isStaff(u) ? {} : u.farmId && u.farm?.active ? { id: u.farmId } : { id: { in: [] } }
  const farms = await prisma.farm.findMany({ where, include, orderBy: { createdAt: 'asc' } })
  res.json({ farms: farms.map((f) => serializeFarm(f, u)) })
})

farmsRouter.get('/:farmId', validate({ params: farmIdParams }), async (req, res) => {
  const farm = await loadFarm(req.user, req.params.farmId, { include })
  res.json({ farm: serializeFarm(farm, req.user) })
})

farmsRouter.post(
  '/',
  validate({
    body: z
      .object({ name: label(), location: label(200).nullable().optional(), timezone: timezone.optional(), maxRunS: maxRunS.optional() })
      .strict(),
  }),
  async (req, res) => {
    if (!canManageFarmStructure(req.user)) throw new HttpError(403, 'FORBIDDEN')
    const farm = await prisma.farm.create({ data: req.body, include })
    await audit(req, { action: 'farm.create', farmId: farm.id, entityType: 'farm', entityId: farm.id, details: req.body })
    res.status(201).json({ farm: serializeFarm(farm, req.user) })
  },
)

farmsRouter.patch(
  '/:farmId',
  validate({
    params: farmIdParams,
    body: z
      .object({ name: label(), location: label(200).nullable(), maxRunS, timezone, active: z.boolean() })
      .partial()
      .strict(),
  }),
  async (req, res) => {
    const u = req.user
    const before = await loadFarm(u, req.params.farmId, { include })
    if (!canEditFarmSettings(u, before.id)) throw new HttpError(403, 'FORBIDDEN')
    // Enabling/disabling a farm and its time zone are platform decisions.
    if (!isStaff(u) && ('active' in req.body || 'timezone' in req.body)) throw new HttpError(403, 'FORBIDDEN')

    const farm = await prisma.farm.update({ where: { id: before.id }, data: req.body, include })
    const changes = {}
    for (const k of Object.keys(req.body)) if (before[k] !== farm[k]) changes[k] = { from: before[k], to: farm[k] }
    if (Object.keys(changes).length) {
      await audit(req, { action: 'farm.update', farmId: farm.id, entityType: 'farm', entityId: farm.id, details: { changes } })
    }
    if (changes.maxRunS) await syncConfig(farm.id)
    res.json({ farm: serializeFarm(farm, u) })
  },
)

// Deleting a farm deletes its plots, devices, history and schedules. Its
// Client / Member accounts are kept but unlinked (they can't do anything
// until an Admin assigns them a farm), and its controller is unlinked.
farmsRouter.delete('/:farmId', validate({ params: farmIdParams }), async (req, res) => {
  if (!canManageFarmStructure(req.user)) throw new HttpError(403, 'FORBIDDEN')
  const farm = await loadFarm(req.user, req.params.farmId, { include })
  await prisma.farm.delete({ where: { id: farm.id } })
  if (farm.controller) await clearDevice(farm.controller.deviceId)
  await audit(req, {
    action: 'farm.delete',
    entityType: 'farm',
    entityId: farm.id,
    details: { name: farm.name, controller: farm.controller?.deviceId ?? null },
  })
  res.status(204).end()
})
