import { prisma } from '../db.js'
import { logger } from '../logger.js'
import { emit } from '../realtime/hub.js'
import { raiseAlert } from '../services/alerts.js'
import { SCHEMAS, pulseMetaSchema } from './schemas.js'

// What the server does with each message from a Pi (pi/docs/MQTT.md).
// The broker's ACL guarantees a device can only publish under its own
// sf/{deviceId}/, so the topic tells us which controller sent it. Data is
// only accepted from controllers linked to a farm.

export const OFFLINE_AFTER_MS = 90_000 // no message for ~90 s → offline + alert
export const COMMAND_ACK_TIMEOUT_MS = 30_000 // a command nobody answered → EXPIRED
const SEEN_WRITE_EVERY_MS = 15_000 // lastSeenAt is written at most this often
const HISTORY_BUCKET_MS = 60_000 // telemetry history: one row per minute
const MOISTURE_RECOVERED_MARGIN = 2 // % above the threshold before "low moisture" can fire again

const SOURCE = { manual: 'MANUAL', timed: 'TIMED', auto: 'AUTOMATIC', schedule: 'SCHEDULED' }
const RESULT = { done: 'DONE', stopped_early: 'STOPPED_EARLY', failed: 'FAILED', skipped: 'SKIPPED' }
const ALERT_KIND = {
  tank_low: 'TANK_LOW',
  sensor_fault: 'SENSOR_FAULT',
  irrigation_failed: 'IRRIGATION_FAILED',
  irrigation_stopped_early: 'IRRIGATION_STOPPED_EARLY',
  irrigation_skipped: 'IRRIGATION_SKIPPED',
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const lastSeenWrite = new Map() // controllerId → ms
const lowMoisture = new Map() // plotId → true while below the threshold

/** Forget in-memory state (tests). */
export function resetIngestState() {
  lastSeenWrite.clear()
  lowMoisture.clear()
}

/**
 * Handles one message. `kind` is the last topic level; `retained` is true
 * for a retained message delivered on subscribe. Never throws: a bad
 * message is logged and dropped.
 */
export async function handleDeviceMessage(deviceId, kind, raw, { retained = false, now = new Date() } = {}) {
  const schema = SCHEMAS[kind]
  if (!schema) return
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    logger.warn({ deviceId, kind, issues: parsed.error.issues.slice(0, 3) }, 'MQTT: invalid message dropped')
    return
  }
  const msg = parsed.data
  const controller = await prisma.controller.findUnique({ where: { deviceId } })
  if (!controller) {
    logger.warn({ deviceId, kind }, 'MQTT: message from an unknown device dropped')
    return
  }

  if (kind === 'status') return handleStatus(controller, msg, retained, now)
  await markSeen(controller, now)
  if (kind === 'heartbeat' || !controller.farmId) return
  const farmId = controller.farmId
  if (kind === 'telemetry') return handleTelemetry(farmId, msg, now)
  if (kind === 'event') return handleEvent(farmId, msg)
  if (kind === 'alert') return handleAlert(farmId, controller.id, msg)
  if (kind === 'ack') return handleAck(farmId, msg, now)
}

// ─────────────────────────────── health ───────────────────────────────

async function setStatus(controller, status, now, extra = {}) {
  const changed = controller.status !== status
  await prisma.controller.update({
    where: { id: controller.id },
    data: { status, ...(status === 'ONLINE' && { lastSeenAt: now }), ...extra },
  })
  if (status === 'ONLINE') lastSeenWrite.set(controller.id, now.getTime())
  if (!changed || !controller.farmId) return
  if (status === 'OFFLINE') {
    await prisma.device.updateMany({ where: { farmId: controller.farmId }, data: { status: 'OFFLINE' } })
    await prisma.plot.updateMany({ where: { farmId: controller.farmId }, data: { valveOpen: false } })
    await prisma.farm.update({ where: { id: controller.farmId }, data: { pumpOn: false, flowLpm: null } })
    await raiseAlert({ farmId: controller.farmId, controllerId: controller.id, type: 'CONTROLLER_OFFLINE' })
  }
  emit({ type: 'controller', farmId: controller.farmId, data: { status } })
}

async function handleStatus(controller, msg, retained, now) {
  const extra = {
    ...(msg.version !== undefined && { version: msg.version }),
    ...(msg.simulated !== undefined && { simulated: msg.simulated }),
  }
  // A retained "online" read when the server (re)connects: the Pi gets the
  // usual 90 s to prove it with a heartbeat before the watchdog decides.
  await setStatus(controller, msg.state === 'online' ? 'ONLINE' : 'OFFLINE', now, extra)
  if (msg.state === 'offline') logger.info({ deviceId: controller.deviceId, reason: msg.reason, retained }, 'controller offline')
}

/** Any message proves the Pi is connected. */
async function markSeen(controller, now) {
  if (controller.status !== 'ONLINE') return setStatus(controller, 'ONLINE', now)
  const last = lastSeenWrite.get(controller.id) ?? 0
  if (now.getTime() - last < SEEN_WRITE_EVERY_MS) return
  lastSeenWrite.set(controller.id, now.getTime())
  await prisma.controller.update({ where: { id: controller.id }, data: { lastSeenAt: now } })
}

/** Runs every few seconds: silent controllers go offline, unanswered commands expire. */
export async function watchdog(now = new Date()) {
  const silent = await prisma.controller.findMany({
    where: { status: 'ONLINE', OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: new Date(now.getTime() - OFFLINE_AFTER_MS) } }] },
  })
  for (const c of silent) {
    logger.warn({ deviceId: c.deviceId }, 'controller silent for 90 s: offline')
    await setStatus(c, 'OFFLINE', now)
  }

  const stale = await prisma.irrigationCommand.findMany({
    where: { status: 'SENT', createdAt: { lt: new Date(now.getTime() - COMMAND_ACK_TIMEOUT_MS) } },
    select: { id: true, farmId: true, plotId: true, issuedById: true },
  })
  if (stale.length) {
    await prisma.irrigationCommand.updateMany({ where: { id: { in: stale.map((c) => c.id) }, status: 'SENT' }, data: { status: 'EXPIRED', error: 'no_ack' } })
    for (const c of stale) emitCommand(c, 'EXPIRED', 'no_ack')
  }
}

// ───────────────────────────── telemetry ─────────────────────────────

const bucket = (d) => new Date(Math.floor(d.getTime() / HISTORY_BUCKET_MS) * HISTORY_BUCKET_MS)

async function handleTelemetry(farmId, msg, now) {
  const at = new Date(msg.ts)
  const plots = await prisma.plot.findMany({
    where: { farmId },
    select: { id: true, channel: true, moistureThreshold: true, irrigationMode: true, lastReadingAt: true },
  })
  const byChannel = new Map(plots.map((p) => [p.channel, p]))
  const rows = msg.plots.map((r) => ({ r, plot: byChannel.get(r.plot) })).filter((x) => x.plot)

  // History, one row per minute (buffered telemetry sent late keeps its own time).
  await prisma.sensorReading.createMany({
    data: rows.map(({ r, plot }) => ({ plotId: plot.id, moisture: r.moisture_pct, rawV: r.raw_v ?? null, valveOpen: r.valve, recordedAt: bucket(at) })),
    skipDuplicates: true,
  })
  await prisma.farmReading.createMany({
    data: [{ farmId, tankPercent: msg.tank_pct, tankLevelCm: msg.tank_level_cm ?? null, flowLpm: msg.flow_lpm ?? null, pumpOn: msg.pump, recordedAt: bucket(at) }],
    skipDuplicates: true,
  })

  // The live snapshot only moves forward: old buffered readings don't overwrite it.
  const farm = await prisma.farm.findUnique({ where: { id: farmId }, select: { lastTelemetryAt: true } })
  if (farm.lastTelemetryAt && at <= farm.lastTelemetryAt) return
  // A reading from the future (wrong Pi clock) is stored as "now".
  const seenAt = at > now ? now : at

  await prisma.$transaction([
    prisma.farm.update({
      where: { id: farmId },
      data: { tankPercent: msg.tank_pct, tankLevelCm: msg.tank_level_cm ?? null, flowLpm: msg.flow_lpm ?? null, pumpOn: msg.pump, lastTelemetryAt: seenAt },
    }),
    ...rows.map(({ r, plot }) =>
      prisma.plot.update({
        where: { id: plot.id },
        data: { moisture: r.moisture_pct, rawV: r.raw_v ?? null, sensorConnected: r.moisture_pct !== null, valveOpen: r.valve, lastReadingAt: seenAt },
      }),
    ),
  ])
  await updateDeviceStatuses(farmId, msg, rows, now)
  emit({ type: 'telemetry', farmId })

  for (const { r, plot } of rows) await checkLowMoisture(farmId, plot, r.moisture_pct)
}

/** The parts the Pi reports on: sensors that answer are online, the ones that don't are faulty. */
async function updateDeviceStatuses(farmId, msg, rows, now) {
  const failed = rows.filter(({ r }) => r.moisture_pct === null).map(({ r }) => `moisture-${r.plot}`)
  if (msg.tank_pct === null) failed.push('tank-level')
  await prisma.device.updateMany({ where: { farmId, key: { notIn: failed } }, data: { status: 'ONLINE', lastSeenAt: now } })
  if (failed.length) await prisma.device.updateMany({ where: { farmId, key: { in: failed } }, data: { status: 'MALFUNCTION', lastSeenAt: now } })
}

/**
 * "Low moisture" for plots the Pi doesn't water by itself (manual / timed):
 * once when the reading drops below the threshold, again only after it
 * has recovered above it.
 */
async function checkLowMoisture(farmId, plot, moisture) {
  if (moisture === null || plot.irrigationMode === 'AUTOMATIC') {
    lowMoisture.delete(plot.id)
    return
  }
  if (moisture < plot.moistureThreshold) {
    if (lowMoisture.get(plot.id)) return
    lowMoisture.set(plot.id, true)
    await raiseAlert({ farmId, plotId: plot.id, type: 'LOW_MOISTURE', params: { moisture: Math.round(moisture), threshold: plot.moistureThreshold } })
  } else if (moisture >= plot.moistureThreshold + MOISTURE_RECOVERED_MARGIN) {
    lowMoisture.delete(plot.id)
  }
}

// ──────────────────────────── irrigation runs ────────────────────────────

/** schedule_id / cmd_id from the Pi, kept only if they belong to this farm. */
async function ownIds(farmId, msg) {
  const [schedule, command] = await Promise.all([
    msg.schedule_id && UUID.test(msg.schedule_id)
      ? prisma.schedule.findFirst({ where: { id: msg.schedule_id, farmId }, select: { id: true } })
      : null,
    msg.cmd_id && UUID.test(msg.cmd_id) ? prisma.irrigationCommand.findFirst({ where: { id: msg.cmd_id, farmId }, select: { id: true } }) : null,
  ])
  return { scheduleId: schedule?.id ?? null, commandId: command?.id ?? null }
}

/**
 * The AutoCycle row of a pulse (created by its first pulse event). Its sums
 * are kept up to date from the pulses until run_cycle_finished.
 */
async function cycleOf(farmId, plotId, msg, commandId) {
  if (msg.source !== 'auto' || !msg.meta) return null
  const parsed = pulseMetaSchema.safeParse(msg.meta)
  if (!parsed.success) return null
  const m = parsed.data
  const key = { farmId_piCycleId: { farmId, piCycleId: m.cycle_id } }
  const startedAt = msg.started_at ? new Date(msg.started_at) : null
  const cycle = await prisma.autoCycle.upsert({
    where: key,
    create: {
      farmId,
      plotId,
      piCycleId: m.cycle_id,
      manual: m.trigger === 'auto_now',
      commandId: m.pulse === 1 ? commandId : null,
      meta: msg.meta,
      status: 'RUNNING',
      targetPct: m.target_pct ?? null,
      moistureStart: m.pulse === 1 ? (m.moisture ?? null) : null,
      startedAt,
    },
    update: {},
  })
  if (cycle.plotId !== plotId) return null // a cycle id can't move to another plot
  return { cycle, pulse: m.pulse }
}

async function refreshCycleSums(cycleId) {
  const agg = await prisma.irrigationRun.aggregate({
    where: { cycleId, status: { not: 'RUNNING' }, OR: [{ deliveredLiters: { gt: 0 } }, { status: 'DONE' }] },
    _count: { _all: true },
    _sum: { deliveredLiters: true },
  })
  await prisma.autoCycle.updateMany({
    where: { id: cycleId, status: 'RUNNING' },
    data: { pulses: agg._count._all, liters: agg._sum.deliveredLiters ?? 0 },
  })
}

async function handleCycleFinished(farmId, msg) {
  const plot = await prisma.plot.findUnique({ where: { farmId_channel: { farmId, channel: msg.plot } }, select: { id: true } })
  if (!plot) return
  const key = { farmId_piCycleId: { farmId, piCycleId: msg.cycle_id } }
  const existing = await prisma.autoCycle.findUnique({ where: key, select: { plotId: true } })
  if (existing && existing.plotId !== plot.id) return
  const command =
    msg.cmd_id && UUID.test(msg.cmd_id)
      ? await prisma.irrigationCommand.findFirst({ where: { id: msg.cmd_id, farmId }, select: { id: true } })
      : null
  const finished = {
    status: RESULT[msg.result],
    reason: msg.reason ?? null,
    pulses: msg.pulses,
    liters: msg.liters,
    targetPct: msg.target_pct ?? null,
    moistureStart: msg.moisture_start ?? null,
    moistureEnd: msg.moisture_end ?? null,
    startedAt: msg.started_at ? new Date(msg.started_at) : null,
    endedAt: new Date(msg.ended_at),
  }
  const cycle = await prisma.autoCycle.upsert({
    where: key,
    create: {
      farmId,
      plotId: plot.id,
      piCycleId: msg.cycle_id,
      manual: msg.trigger === 'auto_now',
      commandId: command?.id ?? null,
      meta: msg.meta ?? {},
      ...finished,
    },
    update: { ...finished, ...(command && { commandId: command.id }) },
  })
  emit({ type: 'run', farmId, plotId: plot.id, data: { cycleId: cycle.id, status: cycle.status } })
}

async function handleEvent(farmId, msg) {
  if (msg.type === 'run_cycle_finished') return handleCycleFinished(farmId, msg)
  const plot = await prisma.plot.findUnique({ where: { farmId_channel: { farmId, channel: msg.plot } }, select: { id: true, lastWateredAt: true } })
  if (!plot) return
  const ids = await ownIds(farmId, msg)
  const pulse = await cycleOf(farmId, plot.id, msg, ids.commandId)
  const key = { farmId_piRunId: { farmId, piRunId: msg.run_id } }
  const startedAt = msg.started_at ? new Date(msg.started_at) : null
  const common = {
    source: SOURCE[msg.source],
    targetLiters: msg.target_liters ?? null,
    occurrence: msg.occurrence ?? null,
    meta: msg.meta ?? {},
    startedAt,
    ...ids,
    ...(pulse && { cycleId: pulse.cycle.id, pulse: pulse.pulse }),
  }

  let run
  if (msg.type === 'run_started') {
    const existing = await prisma.irrigationRun.findUnique({ where: key, select: { status: true } })
    if (existing && existing.status !== 'RUNNING') return // already finished (a duplicate start)
    run = await prisma.irrigationRun.upsert({
      where: key,
      create: { farmId, plotId: plot.id, piRunId: msg.run_id, status: 'RUNNING', ...common },
      update: common,
    })
    await prisma.plot.update({ where: { id: plot.id }, data: { valveOpen: true } })
  } else {
    const endedAt = new Date(msg.ended_at)
    const finished = {
      ...common,
      status: RESULT[msg.result],
      reason: msg.reason ?? null,
      deliveredLiters: msg.liters ?? 0,
      endedAt,
      durationS: startedAt ? Math.max(0, (endedAt - startedAt) / 1000) : null,
    }
    run = await prisma.irrigationRun.upsert({
      where: key,
      create: { farmId, plotId: plot.id, piRunId: msg.run_id, ...finished },
      update: finished,
    })
    const watered = (msg.liters ?? 0) > 0 && (!plot.lastWateredAt || endedAt > plot.lastWateredAt)
    await prisma.plot.update({ where: { id: plot.id }, data: { valveOpen: false, ...(watered && { lastWateredAt: endedAt }) } })
    if (pulse) await refreshCycleSums(pulse.cycle.id)
  }
  emit({ type: 'run', farmId, plotId: plot.id, data: { runId: run.id, status: run.status } })
}

// ─────────────────────────────── alerts ───────────────────────────────

async function handleAlert(farmId, controllerId, msg) {
  // Stopping a run on purpose is in the irrigation history; it isn't an alert.
  if (msg.kind === 'irrigation_stopped_early' && msg.reason === 'user_stop') return
  let plotId = null
  if (msg.plot) {
    const plot = await prisma.plot.findUnique({ where: { farmId_channel: { farmId, channel: msg.plot } }, select: { id: true } })
    if (!plot) return
    plotId = plot.id
  }
  const params = {
    ...(msg.reason && { reason: msg.reason }),
    ...(msg.run_id && { runId: msg.run_id }),
    ...(msg.schedule_id && UUID.test(msg.schedule_id) && { scheduleId: msg.schedule_id }),
  }
  await raiseAlert({ farmId, plotId, controllerId, type: ALERT_KIND[msg.kind], params })
}

// ─────────────────────────────── acks ───────────────────────────────

function emitCommand(command, status, error) {
  emit({
    type: 'command',
    farmId: command.farmId,
    plotId: command.plotId,
    data: { commandId: command.id, status, error: error ?? null, issuedById: command.issuedById },
  })
}

async function handleAck(farmId, msg, now) {
  if (!UUID.test(msg.cmd_id)) return
  const command = await prisma.irrigationCommand.findFirst({ where: { id: msg.cmd_id, farmId } })
  if (!command || command.status !== 'SENT') return // unknown, another farm's, or already answered
  const status = msg.ok ? 'ACKED' : 'REJECTED'
  const error = msg.ok ? null : (msg.error ?? 'unknown')
  await prisma.irrigationCommand.update({ where: { id: command.id }, data: { status, error, ackedAt: now } })
  emitCommand(command, status, error)
}
