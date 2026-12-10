import { createApp } from './app.js'
import { config } from './config.js'
import { logger } from './logger.js'
import { prisma } from './db.js'
import { startJobs } from './jobs.js'
import { startMqttBridge } from './mqtt/bridge.js'
import { closeAll as closeLiveStreams } from './realtime/hub.js'

const app = createApp()
const server = app.listen(config.PORT, () => {
  logger.info(`Smart Farm API listening on http://localhost:${config.PORT} (${config.NODE_ENV})`)
})
// Subscription reminders and the weekly email report (hourly).
const stopJobs = startJobs()
// The Raspberry Pi link (MQTT) and its watchdog.
const stopMqtt = startMqttBridge()

// Finish in-flight requests and close the DB pool on Ctrl+C / docker stop.
async function shutdown(signal) {
  logger.info(`${signal} received, shutting down`)
  stopJobs()
  // Live streams never end on their own; close them so server.close() can finish.
  closeLiveStreams()
  server.close(async () => {
    await stopMqtt().catch(() => {})
    await prisma.$disconnect()
    process.exit(0)
  })
  // Don't hang forever on a stuck connection.
  setTimeout(() => process.exit(1), 10_000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
