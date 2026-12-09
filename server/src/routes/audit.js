import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { authenticate } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { uuid } from '../validation/common.js'
import { canViewAudit, isStaff } from '../auth/permissions.js'

// Audit log viewer. Staff see every entry (optionally one farm's); a Client
// sees only their own farm's entries. Members have no access. Read-only.
export const auditRouter = Router()
auditRouter.use(authenticate)

auditRouter.get(
  '/',
  validate({
    query: z.object({
      farmId: uuid.optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
      // Entries older than this id (ids only grow): pagination cursor.
      before: z.string().regex(/^\d{1,19}$/).optional(),
    }),
  }),
  async (req, res) => {
    const u = req.user
    const { limit, before } = req.validQuery
    const farmId = isStaff(u) ? req.validQuery.farmId : u.farmId
    if (!canViewAudit(u, farmId)) throw new HttpError(403, 'FORBIDDEN')
    if (!isStaff(u) && req.validQuery.farmId && req.validQuery.farmId !== u.farmId) throw new HttpError(403, 'FORBIDDEN')

    const rows = await prisma.auditLog.findMany({
      where: { ...(farmId && { farmId }), ...(before && { id: { lt: BigInt(before) } }) },
      orderBy: { id: 'desc' },
      take: limit,
    })
    res.json({
      entries: rows.map((e) => ({
        id: e.id.toString(),
        actorId: e.actorId,
        actorEmail: e.actorEmail,
        farmId: e.farmId,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        details: e.details,
        createdAt: e.createdAt,
        ...(isStaff(u) && { ip: e.ip }),
      })),
      nextBefore: rows.length === limit ? rows.at(-1).id.toString() : null,
    })
  },
)
