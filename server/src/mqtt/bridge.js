import { readFileSync } from 'node:fs'
import mqtt from 'mqtt'
import { config } from '../config.js'
import { logger } from '../logger.js'
import { prisma } from '../db.js'
import { setTransport, syncAll } from '../services/deviceLink.js'
import { handleDeviceMessage, watchdog } from './ingest.js'

// The server's connection to the MQTT broker (pi/docs/MQTT.md).
// - Subscribes to what every Pi sends (sf/+/status|heartbeat|telemetry|event|alert|ack).
// - Plugs itself into services/deviceLink.js to publish cmd / config / schedules.
// - On every (re)connect re-publishes each linked farm's retained config and
//   schedules, so a broker that lost them is brought up to date.
// - Persistent session (fixed client id, clean: false): QoS 1 messages a Pi
//   sends while the server is down wait at the broker.

const TOPICS = ['status', 'heartbeat', 'telemetry', 'event', 'alert', 'ack'].map((k) => `sf/+/${k}`)
const TOPIC = /^sf\/([A-Za-z0-9_-]{1,64})\/([a-z]+)$/
const PUBLISH_TIMEOUT_MS = 5_000
const WATCHDOG_EVERY_MS = 15_000

/** Starts the bridge. Returns stop(). Does nothing without MQTT_URL. */
export function startMqttBridge() {
  if (!config.MQTT_URL) {
    logger.warn('MQTT_URL is empty: no device link (irrigation commands will be refused)')
    return async () => {}
  }

  const client = mqtt.connect(config.MQTT_URL, {
    clientId: config.MQTT_CLIENT_ID,
    clean: false,
    username: config.MQTT_USER,
    password: config.MQTT_PASSWORD,
    reconnectPeriod: 3_000,
    connectTimeout: 10_000,
    ...(config.MQTT_CA_FILE && { ca: readFileSync(config.MQTT_CA_FILE) }),
  })

  setTransport({
    // Refused at once when not connected: the website tells the user the
    // controller can't be reached instead of queueing a start for later.
    async publish(topic, payload, { qos = 1, retain = false } = {}) {
      if (!client.connected) {
        logger.warn({ topic }, 'MQTT publish refused: not connected to the broker')
        return false
      }
      const sent = client.publishAsync(topic, JSON.stringify(payload), { qos, retain }).then(() => true)
      const timeout = new Promise((resolve) => setTimeout(() => resolve(false), PUBLISH_TIMEOUT_MS).unref())
      const ok = await Promise.race([sent, timeout])
      if (!ok) logger.warn({ topic }, 'MQTT publish not acknowledged by the broker in time')
      return ok
    },
  })

  // One message at a time, in arrival order (run_started before run_finished …).
  let queue = Promise.resolve()
  client.on('message', (topic, buf, packet) => {
    const m = TOPIC.exec(topic)
    if (!m) return
    let payload
    try {
      payload = JSON.parse(buf.toString('utf8'))
    } catch {
      logger.warn({ topic }, 'MQTT: message is not JSON, dropped')
      return
    }
    queue = queue
      .then(() => handleDeviceMessage(m[1], m[2], payload, { retained: packet.retain }))
      .catch((err) => logger.error({ err, topic }, 'MQTT: message handling failed'))
  })

  client.on('connect', async (connack) => {
    logger.info({ url: config.MQTT_URL, sessionPresent: connack.sessionPresent }, 'MQTT connected')
    try {
      await client.subscribeAsync(TOPICS, { qos: 1 })
      const linked = await prisma.controller.findMany({ where: { farmId: { not: null } }, select: { farmId: true } })
      for (const c of linked) await syncAll(c.farmId)
    } catch (err) {
      logger.error({ err }, 'MQTT: subscribe / sync after connect failed')
    }
  })
  client.on('reconnect', () => logger.debug('MQTT reconnecting'))
  client.on('close', () => logger.warn('MQTT connection closed'))
  client.on('error', (err) => logger.error({ err: err.message }, 'MQTT error'))

  const timer = setInterval(() => {
    watchdog().catch((err) => logger.error({ err }, 'MQTT watchdog failed'))
  }, WATCHDOG_EVERY_MS)

  return async function stop() {
    clearInterval(timer)
    setTransport(null)
    await client.endAsync()
  }
}
