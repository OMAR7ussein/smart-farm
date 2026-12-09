// Alert wording and colour, shared by the dashboard and the Alerts page.
export const SEVERITY_TONE = { CRITICAL: 'bad', WARNING: 'warn', INFO: 'neutral' }

/** `plotName`: { [plotId]: name }. */
export function alertText(t, alert, plotName = {}) {
  const plot = alert.plotId ? plotName[alert.plotId] : null
  const key = alert.type === 'SENSOR_FAULT' && plot ? 'SENSOR_FAULT_PLOT' : alert.type
  return t(`alerts.${key}`, { plot: plot ?? '' })
}
