import { createContext, useContext, useRef, useState } from 'react'
import {
  farms as initialFarms,
  plots as initialPlots,
  devices as initialDevices,
  alerts as initialAlerts,
  irrigationLog as initialLog,
  users as initialUsers,
} from '../data/mockData'

const FarmDataContext = createContext(null)

let plotIdCounter = initialPlots.length + 1
let logIdCounter = initialLog.length + 1
let farmIdCounter = initialFarms.length + 1
let userIdCounter = initialUsers.length + 1
let deviceIdCounter = initialDevices.length + 1
let alertIdCounter = initialAlerts.length + 1

const LOW_TANK_LEVEL_THRESHOLD = 20

// A plot's live status, derived from its moisture reading vs. its own
// threshold (rather than a static seeded value): offline if the sensor is
// disconnected, low if moisture has dropped below the threshold, ok otherwise.
function computeMoistureStatus(plot) {
  if (!plot.sensorConnected) return 'offline'
  if (plot.moisture < plot.moistureThreshold) return 'low'
  return 'ok'
}

export function FarmDataProvider({ children }) {
  const [farms, setFarms] = useState(initialFarms)
  const [plots, setPlots] = useState(initialPlots)
  const [devices, setDevices] = useState(initialDevices)
  const [alerts, setAlerts] = useState(initialAlerts)
  const [irrigationLog, setIrrigationLog] = useState(initialLog)
  // Pop-up toasts — one per newly-raised alert, shown on top of whatever page
  // the user is on and auto-dismissed by the toast UI itself.
  const [toasts, setToasts] = useState([])
  // Every login-able account (admin, client, and member) lives here now, so
  // AuthContext can authenticate against accounts Admin or a Client creates
  // at runtime, not just the ones seeded in mockData.
  const [accounts, setAccounts] = useState(initialUsers)

  // Pending auto-stop timers for plots running in 'timed' mode, keyed by
  // plot id. Not React state — a timer id has no reason to trigger a
  // re-render on its own.
  const timerRefs = useRef({})

  function clearPlotTimer(plotId) {
    if (timerRefs.current[plotId]) {
      clearTimeout(timerRefs.current[plotId])
      delete timerRefs.current[plotId]
    }
  }

  function logCommand(entry) {
    setIrrigationLog((prev) => [
      { id: `cmd-${logIdCounter++}`, time: new Date().toLocaleString('en-GB').replace(',', ''), ...entry },
      ...prev,
    ])
  }

  // Pops up a toast for a newly-raised alert; the toast UI auto-removes it
  // after a few seconds, independent of the alert itself (which stays in the
  // Alerts list until dismissed there).
  function pushToast(alert) {
    setToasts((prev) => [...prev, alert])
  }

  function dismissToast(toastId) {
    setToasts((prev) => prev.filter((t) => t.id !== toastId))
  }

  // Raises a "soil moisture low" alert for a plot, unless one is already
  // active for it (so repeatedly crossing the threshold doesn't spam alerts).
  function raiseLowMoistureAlert(plot) {
    const alreadyAlerted = alerts.some((a) => a.plotId === plot.id && a.message.includes('soil moisture low'))
    if (alreadyAlerted) return
    const newAlert = {
      id: `al-${alertIdCounter++}`,
      farmId: plot.farmId,
      plotId: plot.id,
      severity: 'critical',
      message: `${plot.name} soil moisture low (${plot.moisture}%)`,
      time: new Date().toLocaleString('en-GB').replace(',', ''),
    }
    setAlerts((prev) => [newAlert, ...prev])
    pushToast(newAlert)
  }

  // Raises a "water tank level low" alert for a farm, unless one is already
  // active for it (so repeatedly dipping below the threshold doesn't spam alerts).
  function raiseLowTankAlert(farm) {
    const alreadyAlerted = alerts.some((a) => a.farmId === farm.id && a.message.includes('tank level low'))
    if (alreadyAlerted) return
    const newAlert = {
      id: `al-${alertIdCounter++}`,
      farmId: farm.id,
      severity: 'critical',
      message: `Water tank level low (${farm.waterTankLevel}%)`,
      time: new Date().toLocaleString('en-GB').replace(',', ''),
    }
    setAlerts((prev) => [newAlert, ...prev])
    pushToast(newAlert)
  }

  // Generic farm editor. When waterTankLevel is part of the change and drops
  // below the low-tank threshold, raises an alert automatically.
  function updateFarm(farmId, changes) {
    const farm = farms.find((f) => f.id === farmId)
    if (!farm) return
    const merged = { ...farm, ...changes }
    setFarms((prev) => prev.map((f) => (f.id === farmId ? merged : f)))
    const wasLow = farm.waterTankLevel < LOW_TANK_LEVEL_THRESHOLD
    const isLow = merged.waterTankLevel < LOW_TANK_LEVEL_THRESHOLD
    if ('waterTankLevel' in changes && isLow && !wasLow) {
      raiseLowTankAlert(merged)
    }
  }

  // Manual open/close — always available, whatever mode the plot is in (a
  // running automatic or timed irrigation can always be stopped by hand).
  // Closing a plot, by hand or automatically, cancels any pending timed
  // auto-stop for it.
  function setValve(plotId, open, { mode = 'manual', by = 'You' } = {}) {
    if (!open) clearPlotTimer(plotId)
    setPlots((prev) =>
      prev.map((p) => (p.id === plotId ? { ...p, valveOpen: open, status: open ? 'ok' : p.status } : p)),
    )
    const plot = plots.find((p) => p.id === plotId)
    logCommand({
      plot: plot?.name ?? plotId,
      mode,
      action: open ? 'Started irrigation' : 'Stopped irrigation',
      by,
    })
  }

  // Timed mode: opens the valve now and schedules it to close itself after
  // the given duration, with no further action needed from the user. A
  // manual stop before then (setValve) cancels the pending timer.
  function runForDuration(plotId, minutes, by = 'You') {
    clearPlotTimer(plotId)
    const plot = plots.find((p) => p.id === plotId)
    setPlots((prev) => prev.map((p) => (p.id === plotId ? { ...p, valveOpen: true, status: 'ok' } : p)))
    logCommand({
      plot: plot?.name ?? plotId,
      mode: 'timed',
      action: `Started — will stop automatically after ${minutes} minute${minutes === 1 ? '' : 's'}`,
      by,
    })
    timerRefs.current[plotId] = setTimeout(() => {
      delete timerRefs.current[plotId]
      setPlots((prev) => prev.map((p) => (p.id === plotId ? { ...p, valveOpen: false } : p)))
      logCommand({
        plot: plot?.name ?? plotId,
        mode: 'timed',
        action: `Stopped automatically after ${minutes} minute${minutes === 1 ? '' : 's'}`,
        by: 'System (auto)',
      })
    }, minutes * 60 * 1000)
  }

  // Automatic mode: opens the valve on its own once moisture drops below
  // the plot's threshold, and closes it once moisture recovers to the
  // threshold or above. Called whenever the moisture reading, the
  // threshold, or the mode itself changes, so switching a plot to
  // automatic while it is already dry starts irrigation immediately.
  function evaluateAutomaticRule(plot, by = 'System (auto)') {
    if (plot.irrigationMode !== 'automatic' || !plot.sensorConnected) return
    const shouldBeOpen = plot.moisture < plot.moistureThreshold
    if (shouldBeOpen === plot.valveOpen) return
    clearPlotTimer(plot.id)
    setPlots((prev) =>
      prev.map((p) => (p.id === plot.id ? { ...p, valveOpen: shouldBeOpen, status: shouldBeOpen ? 'ok' : p.status } : p)),
    )
    logCommand({
      plot: plot.name,
      mode: 'automatic',
      action: shouldBeOpen
        ? `Started automatically (moisture ${plot.moisture}% below ${plot.moistureThreshold}% threshold)`
        : `Stopped automatically (moisture recovered to ${plot.moisture}%)`,
      by,
    })
  }

  function setMoistureThreshold(plotId, threshold, by = 'You') {
    const plot = plots.find((p) => p.id === plotId)
    if (!plot) return
    const status = computeMoistureStatus({ ...plot, moistureThreshold: threshold })
    setPlots((prev) => prev.map((p) => (p.id === plotId ? { ...p, moistureThreshold: threshold, status } : p)))
    logCommand({ plot: plot.name, mode: 'moisture-threshold', action: `Threshold set to ${threshold}%`, by })
    if (status === 'low') {
      raiseLowMoistureAlert({ ...plot, moistureThreshold: threshold })
    }
    evaluateAutomaticRule({ ...plot, moistureThreshold: threshold }, by)
  }

  // Switches a plot between manual, automatic (moisture-threshold) and
  // timed irrigation. Leaving timed mode cancels its pending auto-stop.
  function setIrrigationMode(plotId, mode, by = 'You') {
    const plot = plots.find((p) => p.id === plotId)
    if (!plot || plot.irrigationMode === mode) return
    clearPlotTimer(plotId)
    setPlots((prev) => prev.map((p) => (p.id === plotId ? { ...p, irrigationMode: mode } : p)))
    logCommand({ plot: plot.name, mode: 'mode-change', action: `Irrigation mode set to ${mode}`, by })
    if (mode === 'automatic') {
      evaluateAutomaticRule({ ...plot, irrigationMode: 'automatic' }, by)
    }
  }

  function addPlot(farmId, { name, crop, icon = 'sprout', moistureThreshold = 35 }) {
    const moisture = 40
    const sensorConnected = true
    const newPlot = {
      id: `plot-${plotIdCounter++}`,
      farmId,
      name,
      crop,
      icon,
      moisture,
      moistureThreshold,
      status: computeMoistureStatus({ moisture, moistureThreshold, sensorConnected }),
      sensorConnected,
      valveOpen: false,
      lastWatered: '—',
    }
    setPlots((prev) => [...prev, newPlot])
    setFarms((prev) => prev.map((f) => (f.id === farmId ? { ...f, plotCount: f.plotCount + 1 } : f)))
    if (newPlot.status === 'low') raiseLowMoistureAlert(newPlot)
    return newPlot
  }

  function updatePlot(plotId, changes) {
    const plot = plots.find((p) => p.id === plotId)
    if (!plot) return
    let merged = { ...plot, ...changes }
    // Only recompute status when something that affects it actually changed —
    // ordinary edits like renaming a plot or its crop leave status untouched.
    if ('moisture' in changes || 'moistureThreshold' in changes || 'sensorConnected' in changes) {
      merged = { ...merged, status: computeMoistureStatus(merged) }
    }
    setPlots((prev) => prev.map((p) => (p.id === plotId ? merged : p)))
    if (merged.status === 'low' && plot.status !== 'low') {
      raiseLowMoistureAlert(merged)
    }
    if ('moisture' in changes || 'moistureThreshold' in changes || 'sensorConnected' in changes) {
      evaluateAutomaticRule(merged)
    }
  }

  function removePlot(plotId) {
    const plot = plots.find((p) => p.id === plotId)
    if (!plot) return
    setPlots((prev) => prev.filter((p) => p.id !== plotId))
    setFarms((prev) =>
      prev.map((f) => (f.id === plot.farmId ? { ...f, plotCount: Math.max(f.plotCount - 1, 0) } : f)),
    )
  }

  function addFarm({ name, location, clientId }) {
    const newFarm = {
      id: `farm-${farmIdCounter++}`,
      name,
      clientId,
      location,
      status: 'online',
      active: true,
      plotCount: 0,
      waterTankLevel: 100,
      flowRateLpm: 0,
      totalWaterUsedLiters: 0,
      createdAt: new Date().toISOString().slice(0, 10),
    }
    setFarms((prev) => [...prev, newFarm])
    return newFarm
  }

  // Admin-only: permanently removes a farm along with everything scoped to
  // it (plots, devices, alerts), so no orphaned records are left pointing at
  // a farmId that no longer exists.
  function removeFarm(farmId) {
    setFarms((prev) => prev.filter((f) => f.id !== farmId))
    setPlots((prev) => prev.filter((p) => p.farmId !== farmId))
    setDevices((prev) => prev.filter((d) => d.farmId !== farmId))
    setAlerts((prev) => prev.filter((a) => a.farmId !== farmId))
  }

  // Admin can create any kind of account (admin / client / member) for any
  // farm; a Client can only create member accounts for their own farm
  // (enforced by what the Users page lets them submit, not here).
  function createAccount({ name, email, password, role, farmId, permissions, plotAccess }) {
    const newAccount = {
      id: `u-${role}-${userIdCounter++}`,
      name,
      email,
      password,
      role,
      active: true,
      ...(farmId ? { farmId } : {}),
      ...(role === 'member'
        ? { permissions: permissions ?? emptyPermissionsTemplate(), plotAccess: plotAccess ?? {} }
        : {}),
    }
    setAccounts((prev) => [...prev, newAccount])

    // Creating a Client account for a farm that doesn't have one yet links it,
    // so Farm Management / Users tables resolve to a real account.
    if (role === 'client' && farmId) {
      setFarms((prev) => prev.map((f) => (f.id === farmId ? { ...f, clientId: newAccount.id } : f)))
    }
    return newAccount
  }

  function updateAccountPermissions(accountId, permissions) {
    setAccounts((prev) => prev.map((a) => (a.id === accountId ? { ...a, permissions } : a)))
  }

  // Generic account editor — used for name/email changes and, importantly,
  // letting an account owner change their own password from the Profile page.
  function updateAccount(accountId, changes) {
    setAccounts((prev) => prev.map((a) => (a.id === accountId ? { ...a, ...changes } : a)))
  }

  function removeAccount(accountId) {
    setAccounts((prev) => prev.filter((a) => a.id !== accountId))
  }

  // viewReports / controlIrrigation / editPlots now live per plot in
  // plotAccess — this is only the farm-wide permission left.
  function emptyPermissionsTemplate() {
    return { viewDevices: false }
  }

  function addDevice(farmId, { name, type = 'sensor', plotId } = {}) {
    const newDevice = {
      id: `dev-${deviceIdCounter++}`,
      farmId,
      name,
      type,
      plotId: plotId || undefined,
      status: 'online',
      lastSeen: new Date().toLocaleString('en-GB').replace(',', ''),
    }
    setDevices((prev) => [...prev, newDevice])
    return newDevice
  }

  function updateDevice(deviceId, changes) {
    setDevices((prev) => prev.map((d) => (d.id === deviceId ? { ...d, ...changes } : d)))
  }

  function removeDevice(deviceId) {
    setDevices((prev) => prev.filter((d) => d.id !== deviceId))
  }

  function dismissAlert(alertId) {
    setAlerts((prev) => prev.filter((a) => a.id !== alertId))
  }

  // Kept so the Client's "invite member" UI doesn't need to change shape —
  // both now go through the same accounts list under the hood.
  function inviteMember(farmId, { name, email, password, permissions, plotAccess }) {
    return createAccount({ name, email, password, role: 'member', farmId, permissions, plotAccess })
  }

  // Which plots a user is allowed to see/control, for a given permission.
  // Admin and Client always see every plot on the relevant farm; a Member
  // only sees the plots where plotAccess[plotId][permissionKey] is true —
  // each plot has its own independent set of permissions, so the same
  // member can have full control on one plot and view-only on another, or
  // no access at all to a third.
  function getPlotsForUser(user, permissionKey = 'viewReports') {
    if (!user) return []
    const farmId = user.farmId ?? farms[0]?.id
    const farmPlots = plots.filter((p) => p.farmId === farmId)
    if (user.role !== 'member') return farmPlots
    const access = user.plotAccess ?? {}
    return farmPlots.filter((p) => Boolean(access[p.id]?.[permissionKey]))
  }

  const updateMemberPermissions = updateAccountPermissions
  const removeMember = removeAccount

  const value = {
    farms,
    plots,
    devices,
    alerts,
    irrigationLog,
    accounts,
    toasts,
    dismissToast,
    setValve,
    runForDuration,
    setMoistureThreshold,
    setIrrigationMode,
    addPlot,
    updatePlot,
    removePlot,
    addFarm,
    updateFarm,
    removeFarm,
    addDevice,
    updateDevice,
    removeDevice,
    dismissAlert,
    createAccount,
    updateAccountPermissions,
    updateAccount,
    removeAccount,
    inviteMember,
    updateMemberPermissions,
    removeMember,
    getPlotsByFarm: (farmId) => plots.filter((p) => p.farmId === farmId),
    getPlotsForUser,
    getDevicesByFarm: (farmId) => devices.filter((d) => d.farmId === farmId),
    getAlertsByFarm: (farmId) => alerts.filter((a) => a.farmId === farmId),
    getMembersByFarm: (farmId) => accounts.filter((a) => a.farmId === farmId && a.role === 'member'),
  }

  return <FarmDataContext.Provider value={value}>{children}</FarmDataContext.Provider>
}

export function useFarmData() {
  const ctx = useContext(FarmDataContext)
  if (!ctx) throw new Error('useFarmData must be used within FarmDataProvider')
  return ctx
}
