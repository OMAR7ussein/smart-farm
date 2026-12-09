import { canViewDevices, plotPermissions } from './auth/permissions.js'
import { dateOnly } from './services/time.js'
import { nextRunAt } from './services/schedules.js'

// The only shapes domain data leaves the API in. Secrets (controller secret
// hash) never leave; BigInt ids are sent as strings.

export function serializeController(c, { full = true } = {}) {
  if (!c) return null
  const out = { status: c.status, lastSeenAt: c.lastSeenAt }
  if (!full) return out
  return {
    id: c.id,
    deviceId: c.deviceId,
    name: c.name,
    farmId: c.farmId,
    ...out,
    version: c.version,
    simulated: c.simulated,
    createdAt: c.createdAt,
  }
}

export function serializeFarm(farm, user) {
  return {
    id: farm.id,
    name: farm.name,
    location: farm.location,
    active: farm.active,
    timezone: farm.timezone,
    maxRunS: farm.maxRunS,
    tankPercent: farm.tankPercent,
    tankLevelCm: farm.tankLevelCm,
    flowLpm: farm.flowLpm,
    pumpOn: farm.pumpOn,
    lastTelemetryAt: farm.lastTelemetryAt,
    // Everyone on the farm sees whether its controller is online; the details only with device access.
    controller: serializeController(farm.controller, { full: canViewDevices(user, farm.id) }),
    ...(farm._count && { plotCount: farm._count.plots }),
    createdAt: farm.createdAt,
  }
}

export function serializePlot(plot, user) {
  return {
    id: plot.id,
    farmId: plot.farmId,
    channel: plot.channel,
    name: plot.name,
    crop: plot.crop,
    icon: plot.icon,
    moistureThreshold: plot.moistureThreshold,
    irrigationMode: plot.irrigationMode,
    durationMinutes: plot.durationMinutes,
    moisture: plot.moisture,
    rawV: plot.rawV,
    sensorConnected: plot.sensorConnected,
    valveOpen: plot.valveOpen,
    lastWateredAt: plot.lastWateredAt,
    lastReadingAt: plot.lastReadingAt,
    permissions: plotPermissions(user, plot),
  }
}

export function serializeDevice(d) {
  return {
    id: d.id,
    farmId: d.farmId,
    controllerId: d.controllerId,
    plotId: d.plotId,
    name: d.name,
    type: d.type,
    key: d.key,
    status: d.status,
    lastSeenAt: d.lastSeenAt,
  }
}

export function serializeAlert(a) {
  return {
    id: a.id,
    farmId: a.farmId,
    plotId: a.plotId,
    type: a.type,
    severity: a.severity,
    params: a.params,
    createdAt: a.createdAt,
    dismissedAt: a.dismissedAt,
  }
}

export function serializeSchedule(s, tz, now = new Date()) {
  return {
    id: s.id,
    farmId: s.farmId,
    plotId: s.plotId,
    startTime: s.startTime,
    liters: s.liters,
    repeat: s.repeat,
    onceDate: dateOnly(s.onceDate),
    weekdays: s.repeat === 'WEEKLY' ? [...s.weekdays].sort((a, b) => a - b) : [],
    startDate: dateOnly(s.startDate),
    endDate: dateOnly(s.endDate),
    paused: s.paused,
    nextRunAt: nextRunAt(s, tz, now),
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  }
}

export function serializeRun(r) {
  return {
    id: r.id,
    farmId: r.farmId,
    plotId: r.plotId,
    source: r.source,
    status: r.status,
    reason: r.reason,
    scheduleId: r.scheduleId,
    commandId: r.commandId,
    targetLiters: r.targetLiters,
    durationS: r.durationS,
    deliveredLiters: r.deliveredLiters,
    startedAt: r.startedAt,
    endedAt: r.endedAt,
  }
}

export function serializeCommand(c) {
  return {
    id: c.id,
    farmId: c.farmId,
    plotId: c.plotId,
    type: c.type,
    status: c.status,
    error: c.error,
    createdAt: c.createdAt,
    ackedAt: c.ackedAt,
  }
}
