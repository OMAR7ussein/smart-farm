import { Router } from 'express'
import { prisma } from '../db.js'

export const healthRouter = Router()

// Liveness + database check, used by docker-compose healthchecks and uptime monitors.
healthRouter.get('/', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`
    res.json({ status: 'ok', database: 'ok' })
  } catch (err) {
    req.log.error({ err }, 'Health check: database unreachable')
    res.status(503).json({ status: 'degraded', database: 'unreachable' })
  }
})
