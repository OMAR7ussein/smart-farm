import { prisma } from '../db.js'
import { config } from '../config.js'
import { logger } from '../logger.js'
import { scheduleToPi } from './schedules.js'

// Everything the server sends to a Raspberry Pi goes through here, in the
// exact shape of pi/docs/MQTT.md (topics sf/{deviceId}/cmd|config|schedules).
// The MQTT connection itself is plugged in with setTransport() by the MQTT
// bridge (step 5). Without one, messages are only logged; in tests they are
// collected in deviceOutbox.

let transport = null
export const deviceOutbox = []

/** transport.publish(topic, payloadObject, { qos, retain }) → Promise<boolean> */
export function setTransport(t) {
  transport = t
}

async function publish(deviceId, kind, payload, { retain = false } = {}) {
  const topic = `sf/${deviceId}/${kind}`
  if (config.isTest) {
    deviceOutbox.push({ topic, payload, retain })
    return true
  }
  if (!transport) {
    logger.info({ topic }, 'MQTT not connected: message not sent')
    return false
  }
  try {
    return await transport.publish(topic, payload, { qos: 1, retain })
  } catch (err) {
    logger.error({ err, topic }, 'MQTT publish failed')
    return false
  }
}

const MODE_TO_PI = { AUTOMATIC: 'auto', MANUAL: 'manual', TIMED: 'manual' }

/**
 * The retained `config` for a farm. Only what the website controls is sent:
 * max_run_s, the automatic-mode pulse settings and, per plot, the mode and
 * the start-below / target moisture. Everything else keeps the Pi's own
 * defaults (config.yaml).
 */
export async function buildConfig(farmId) {
  const farm = await prisma.farm.findUnique({
    where: { id: farmId },
    select: {
      maxRunS: true,
      autoPulseLiters: true,
      autoSoakMin: true,
      autoMaxPulses: true,
      autoMaxCycleLiters: true,
      plots: { select: { channel: true, irrigationMode: true, moistureThreshold: true, moistureTarget: true } },
    },
  })
  return {
    max_run_s: farm.maxRunS,
    pulse_liters: farm.autoPulseLiters,
    soak_min: farm.autoSoakMin,
    max_pulses: farm.autoMaxPulses,
    max_cycle_liters: farm.autoMaxCycleLiters,
    plots: farm.plots
      .sort((a, b) => a.channel - b.channel)
      .map((p) => ({
        plot: p.channel,
        mode: MODE_TO_PI[p.irrigationMode],
        start_below_pct: p.moistureThreshold,
        target_pct: p.moistureTarget,
      })),
  }
}

/** The retained `schedules` list for a farm (always the full list). */
export async function buildSchedules(farmId) {
  const rows = await prisma.schedule.findMany({
    where: { farmId },
    include: { plot: { select: { channel: true } } },
    orderBy: { createdAt: 'asc' },
  })
  return rows.map((s) => scheduleToPi(s, s.plot.channel))
}

async function controllerOf(farmId) {
  return prisma.controller.findUnique({ where: { farmId }, select: { deviceId: true } })
}

/** Re-publishes the farm's retained config (after a plot / farm setting change). */
export async function syncConfig(farmId) {
  const c = await controllerOf(farmId)
  if (c) await publish(c.deviceId, 'config', await buildConfig(farmId), { retain: true })
}

/** Re-publishes the farm's retained schedule list (after any schedule change). */
export async function syncSchedules(farmId) {
  const c = await controllerOf(farmId)
  if (c) await publish(c.deviceId, 'schedules', await buildSchedules(farmId), { retain: true })
}

/** Both retained messages, e.g. when a controller is linked to a farm. */
export async function syncAll(farmId) {
  await syncConfig(farmId)
  await syncSchedules(farmId)
}

/**
 * When a controller leaves a farm, it must stop running that farm's
 * schedules and settings: replace its retained messages with empty ones
 * (the Pi then falls back to its own defaults and no schedules).
 */
export async function clearDevice(deviceId) {
  await publish(deviceId, 'config', {}, { retain: true })
  await publish(deviceId, 'schedules', [], { retain: true })
}

/** Publishes a command (`cmd`, not retained). `payload` already has cmd_id. */
export async function sendCommand(deviceId, payload) {
  return publish(deviceId, 'cmd', payload)
}
