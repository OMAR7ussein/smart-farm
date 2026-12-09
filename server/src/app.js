import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import { pinoHttp } from 'pino-http'
import { randomUUID } from 'node:crypto'
import { config } from './config.js'
import { logger } from './logger.js'
import { healthRouter } from './routes/health.js'
import { errorHandler, notFound } from './middleware/errors.js'

// Builds the Express app without starting it, so tests can mount it
// in-process (supertest) without opening a port.
export function createApp() {
  const app = express()

  // Behind a reverse proxy in production (HTTPS terminates there); needed so
  // req.ip is the real client address for rate limiting and the audit log.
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

  app.use('/api/health', healthRouter)

  app.use('/api', notFound)
  app.use(notFound)
  app.use(errorHandler)

  return app
}
