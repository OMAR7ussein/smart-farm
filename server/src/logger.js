import pino from 'pino'
import { config } from './config.js'

// Structured JSON logs in production (one object per line, easy to ship to a
// log store); human-readable colored output while developing.
export const logger = pino({
  level: config.LOG_LEVEL,
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.passwordHash', '*.temporaryPassword', '*.currentPassword', '*.newPassword', '*.token'],
    censor: '[redacted]',
  },
  ...(config.isProduction || config.isTest
    ? {}
    : { transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } } }),
})
