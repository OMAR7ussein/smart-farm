import express, { Router } from 'express'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { pinoHttp } from 'pino-http'
import { randomUUID } from 'node:crypto'
import { config } from './config.js'
import { logger } from './logger.js'
import { healthRouter } from './routes/health.js'
import { authRouter } from './routes/auth.js'
import { meRouter } from './routes/me.js'
import { usersRouter } from './routes/users.js'
import { farmsRouter } from './routes/farms.js'
import { plotsRouter } from './routes/plots.js'
import { controllersRouter } from './routes/controllers.js'
import { devicesRouter } from './routes/devices.js'
import { irrigationRouter } from './routes/irrigation.js'
import { schedulesRouter } from './routes/schedules.js'
import { alertsRouter } from './routes/alerts.js'
import { reportsRouter } from './routes/reports.js'
import { auditRouter } from './routes/audit.js'
import { subscriptionRouter } from './routes/subscription.js'
import { billingRouter } from './routes/billing.js'
import { eventsRouter } from './realtime/hub.js'
import { createAuthLimiters } from './middleware/rateLimit.js'
import { authenticate } from './middleware/auth.js'
import { requireWritableSubscription } from './middleware/subscriptionGate.js'
import { errorHandler, notFound } from './middleware/errors.js'

// Builds the Express app without starting it, so tests can mount it
// in-process (supertest) without opening a port.
export function createApp() {
  const app = express()

  // Behind a reverse proxy (Caddy) in production, where HTTPS terminates;
  // needed so req.ip is the real client address for rate limiting and audit.
  app.set('trust proxy', config.isProduction ? 1 : false)
  app.disable('x-powered-by')

  app.use(helmet())
  app.use(
    cors({
      origin(origin, callback) {
        // Same-origin and non-browser requests send no Origin header.
        if (!origin || config.corsOrigins.includes(origin)) return callback(null, true)
        callback(null, false)
      },
      credentials: true,
    }),
  )
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.headers['x-request-id'] ?? randomUUID(),
      autoLogging: { ignore: (req) => req.url === '/api/health' },
    }),
  )
  app.use(express.json({ limit: '100kb' }))
  app.use(cookieParser())
  // API responses are per-user and must never be cached by browsers or proxies.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  app.use('/api/health', healthRouter)
  app.use('/api/auth', authRouter(createAuthLimiters()))
  app.use('/api/me', meRouter)
  app.use('/api/users', usersRouter)
  app.use('/api/controllers', controllersRouter)
  app.use('/api/audit', auditRouter)
  app.use('/api/billing', billingRouter)
  app.use('/api/events', eventsRouter)
  app.use('/api', subscriptionRouter)
  app.use('/api', domainRouter())

  app.use('/api', notFound)
  app.use(notFound)
  app.use(errorHandler)

  return app
}

// Farm data. These routers mix /farms/:farmId/… and /plots/:id/… paths, so
// authentication runs once here, for every path they serve, and nowhere else.
function domainRouter() {
  const r = Router()
  r.use(['/farms', '/plots', '/devices', '/alerts', '/schedules'], authenticate, requireWritableSubscription())
  r.use('/farms', farmsRouter)
  r.use(plotsRouter, devicesRouter, irrigationRouter, schedulesRouter, alertsRouter, reportsRouter)
  return r
}
