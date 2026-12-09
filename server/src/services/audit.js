import { prisma } from '../db.js'
import { logger } from '../logger.js'

/**
 * Records who did what. Never throws: a failed audit write is logged but
 * doesn't undo the action the user already performed.
 *
 * @param {import('express').Request|null} req  the request (actor + IP), or null for system actions
 * @param {{ action: string, farmId?: string|null, entityType?: string, entityId?: string, details?: object }} entry
 */
export async function audit(req, { action, farmId = null, entityType = null, entityId = null, details = {} }) {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        farmId,
        entityType,
        entityId,
        details,
        actorId: req?.user?.id ?? null,
        actorEmail: req?.user?.email ?? null,
        ip: req?.ip ?? null,
      },
    })
  } catch (err) {
    logger.error({ err, action }, 'Audit log write failed')
  }
}
