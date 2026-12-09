import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { loadFarm } from '../middleware/loaders.js'
import { farmIdParams, idParams } from '../validation/common.js'
import { canAccessFarm, canSeePlot, hasPlotPermission } from '../auth/permissions.js'
import { serializeAlert } from '../serializers.js'
import { audit } from '../services/audit.js'

// Alerts of a farm. Farm-wide alerts (tank, controller offline) are seen by
// everyone on the farm; plot alerts only by those who can see that plot.
// Dismissing: staff and the Client; a Member for plots they control.
export const alertsRouter = Router() // authenticated in app.js (domainRouter)

alertsRouter.get(
  '/farms/:farmId/alerts',
  validate({
    params: farmIdParams,
    query: z.object({
      status: z.enum(['active', 'dismissed', 'all']).default('active'),
      limit: z.coerce.number().int().min(1).max(200).default(50),
      before: z.iso.datetime().optional(),
    }),
  }),
  async (req, res) => {
    const farm = await loadFarm(req.user, req.params.farmId)
    const { status, limit, before } = req.validQuery
    const rows = await prisma.alert.findMany({
      where: {
        farmId: farm.id,
        ...(status === 'active' && { dismissedAt: null }),
        ...(status === 'dismissed' && { dismissedAt: { not: null } }),
        ...(before && { createdAt: { lt: new Date(before) } }),
        ...(req.user.role === 'MEMBER' && {
          OR: [{ plotId: null }, { plotId: { in: req.user.plotAccess.map((a) => a.plotId) } }],
        }),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    })
    res.json({ alerts: rows.map(serializeAlert) })
  },
)

alertsRouter.post('/alerts/:id/dismiss', validate({ params: idParams }), async (req, res) => {
  const u = req.user
  const alert = await prisma.alert.findUnique({ where: { id: req.params.id } })
  const visible =
    alert && canAccessFarm(u, alert.farmId) && (!alert.plotId || canSeePlot(u, { id: alert.plotId, farmId: alert.farmId }))
  if (!visible) throw new HttpError(404, 'ALERT_NOT_FOUND')
  const allowed =
    u.role !== 'MEMBER' || (alert.plotId && hasPlotPermission(u, { id: alert.plotId, farmId: alert.farmId }, 'controlIrrigation'))
  if (!allowed) throw new HttpError(403, 'FORBIDDEN')

  if (alert.dismissedAt) return res.json({ alert: serializeAlert(alert) })
  const updated = await prisma.alert.update({ where: { id: alert.id }, data: { dismissedAt: new Date(), dismissedById: u.id } })
  await audit(req, { action: 'alert.dismiss', farmId: alert.farmId, entityType: 'alert', entityId: alert.id, details: { type: alert.type } })
  res.json({ alert: serializeAlert(updated) })
})
