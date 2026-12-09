// What the signed-in user may do, for showing / hiding controls. The server
// checks every one of these again (auth/permissions.js); this only keeps the
// UI from offering actions that would be refused.

export const isStaff = (u) => u?.role === 'OWNER' || u?.role === 'ADMIN'
export const isFarmManager = (u) => isStaff(u) || u?.role === 'CLIENT'
export const canManageSubscriptions = (u) => u?.role === 'OWNER' || (u?.role === 'ADMIN' && Boolean(u.canManageSubscriptions))

/** Some plot of the farm with this permission (viewReports / controlIrrigation / editPlots). */
export const anyPlot = (u, key) => isFarmManager(u) || (u?.plotAccess ?? []).some((a) => a[key])
export const canSeeDevices = (u) => isFarmManager(u) || Boolean(u?.viewDevices)
