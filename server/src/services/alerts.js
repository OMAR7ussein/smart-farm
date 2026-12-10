import { prisma } from '../db.js'
import { logger } from '../logger.js'
import { canSeePlot } from '../auth/permissions.js'
import { serializeAlert } from '../serializers.js'
import { emit } from '../realtime/hub.js'
import { sendAlertEmail } from './emails.js'

// Every alert is created here: stored, pushed to the website (in-app) and,
// for the important ones, emailed to the farm's people who turned email
// alerts on (Settings → notifications).

export const SEVERITY = {
  TANK_LOW: 'CRITICAL',
  SENSOR_FAULT: 'WARNING',
  IRRIGATION_FAILED: 'CRITICAL',
  IRRIGATION_STOPPED_EARLY: 'WARNING',
  IRRIGATION_SKIPPED: 'WARNING',
  LOW_MOISTURE: 'WARNING',
  CONTROLLER_OFFLINE: 'CRITICAL',
}

/** Alerts that are also emailed (the tank, a failed run, the controller going offline). */
export const EMAIL_TYPES = new Set(['TANK_LOW', 'IRRIGATION_FAILED', 'CONTROLLER_OFFLINE'])

/**
 * A condition, not an occurrence: while one of these is still active (not
 * dismissed) for the same farm and plot, a repeat is not stored again.
 */
const ONE_ACTIVE = new Set(['TANK_LOW', 'SENSOR_FAULT', 'LOW_MOISTURE', 'CONTROLLER_OFFLINE'])

/**
 * Creates an alert unless it repeats one already there. Returns the alert or null.
 * `params.runId`: alerts about one irrigation run are stored once per run
 * (MQTT QoS 1 may deliver the same message twice).
 */
export async function raiseAlert({ farmId, plotId = null, controllerId = null, type, params = {} }) {
  if (ONE_ACTIVE.has(type)) {
    const open = await prisma.alert.findFirst({ where: { farmId, plotId, type, dismissedAt: null }, select: { id: true } })
    if (open) return null
  }
  if (params.runId) {
    const same = await prisma.alert.findFirst({ where: { farmId, type, params: { path: ['runId'], equals: params.runId } }, select: { id: true } })
    if (same) return null
  }
  const alert = await prisma.alert.create({ data: { farmId, plotId, controllerId, type, severity: SEVERITY[type], params } })
  const plot = plotId ? await prisma.plot.findUnique({ where: { id: plotId }, select: { name: true } }) : null
  emit({ type: 'alert', farmId, plotId, data: { alert: serializeAlert(alert), plotName: plot?.name ?? null } })
  if (EMAIL_TYPES.has(type)) {
    emailAlert(alert).catch((err) => logger.error({ err, alertId: alert.id }, 'alert email failed'))
  }
  return alert
}

/** The farm's Client and Members (who can see the plot) with email alerts on. */
async function emailAlert(alert) {
  const farm = await prisma.farm.findUnique({ where: { id: alert.farmId }, select: { name: true, active: true } })
  if (!farm?.active) return
  const plot = alert.plotId ? await prisma.plot.findUnique({ where: { id: alert.plotId }, select: { name: true } }) : null
  const users = await prisma.user.findMany({
    where: { farmId: alert.farmId, active: true, role: { in: ['CLIENT', 'MEMBER'] } },
    include: { plotAccess: { select: { plotId: true } }, farm: { select: { id: true, active: true } } },
  })
  for (const u of users) {
    if (u.notificationPrefs?.email === false) continue
    if (alert.plotId && !canSeePlot(u, { id: alert.plotId, farmId: alert.farmId })) continue
    await sendAlertEmail(u, alert, farm.name, plot?.name ?? null)
  }
}
