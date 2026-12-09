import { createApp } from './app.js'
import { config } from './config.js'
import { logger } from './logger.js'
import { prisma } from './db.js'
import { startJobs } from './jobs.js'

const app = createApp()
const server = app.listen(config.PORT, () => {
  logger.info(`Smart Farm API listening on http://localhost:${config.PORT} (${config.NODE_ENV})`)
})
// Subscription reminders and the weekly email report (hourly).
const stopJobs = startJobs()

// Finish in-flight requests and close the DB pool on Ctrl+C / docker stop.
async function shutdown(signal) {
  logger.info(`${signal} received, shutting down`)
  stopJobs()
  server.close(async () => {
    await prisma.$disconnect()
    process.exit(0)
  })
  // Don't hang forever on a stuck connection.
  setTimeout(() => process.exit(1), 10_000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
