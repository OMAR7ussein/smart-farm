// Every role / permission rule in one place, as plain functions over the
// authenticated user (req.user, loaded with plotAccess and farm). Routes call
// these instead of re-implementing checks, and the unit tests cover them.
//
// Role hierarchy: OWNER > ADMIN > CLIENT > MEMBER
// - OWNER: everything. Only the Owner creates/manages Admins. Nobody — not
//   even another Owner-level action — can edit, disable or delete the Owner.
// - ADMIN: manages Clients and Members on every farm, farms, plots, devices.
//   Never other Admins.
// - CLIENT: manages Members of their own farm and their per-plot permissions.
// - MEMBER: per-plot viewReports / controlIrrigation / editPlots + farm-wide viewDevices.

export const PLOT_PERMISSIONS = ['viewReports', 'controlIrrigation', 'editPlots']

export function isStaff(user) {
  return user?.role === 'OWNER' || user?.role === 'ADMIN'
}

/** Roles this user may create (and assign when changing a role). */
export function creatableRoles(actor) {
  switch (actor?.role) {
    case 'OWNER':
      return ['ADMIN', 'CLIENT', 'MEMBER']
    case 'ADMIN':
      return ['CLIENT', 'MEMBER']
    case 'CLIENT':
      return ['MEMBER']
    default:
      return []
  }
}

/** May `actor` edit, disable or delete `target`'s account? Never one's own (use /me). */
export function canManageUser(actor, target) {
  if (!actor || !target || actor.id === target.id) return false
  if (target.role === 'OWNER') return false
  switch (actor.role) {
    case 'OWNER':
      return true
    case 'ADMIN':
      return target.role === 'CLIENT' || target.role === 'MEMBER'
    case 'CLIENT':
      return target.role === 'MEMBER' && Boolean(target.farmId) && target.farmId === actor.farmId
    default:
      return false
  }
}

/** May `actor` see `target` in user lists / details? */
export function canViewUser(actor, target) {
  if (!actor || !target) return false
  if (actor.id === target.id || isStaff(actor)) return true
  return canManageUser(actor, target)
}

/**
 * Can the user see this farm at all? Staff see every farm. A Client or Member
 * only their own, and not while the farm is disabled by the platform.
 */
export function canAccessFarm(user, farmId) {
  if (!user || !farmId) return false
  if (isStaff(user)) return true
  return user.farmId === farmId && user.farm?.active !== false
}

/**
 * Per-plot permission check. `plot` needs { id, farmId }.
 * `permission` is one of PLOT_PERMISSIONS.
 */
export function hasPlotPermission(user, plot, permission) {
  if (!PLOT_PERMISSIONS.includes(permission)) throw new Error(`Unknown plot permission: ${permission}`)
  if (!plot || !canAccessFarm(user, plot.farmId)) return false
  if (user.role !== 'MEMBER') return true // staff, or the farm's Client
  const access = user.plotAccess?.find((a) => a.plotId === plot.id)
  return Boolean(access?.[permission])
}

/** Farm-wide "view devices". */
export function canViewDevices(user, farmId) {
  if (!canAccessFarm(user, farmId)) return false
  return user.role !== 'MEMBER' || Boolean(user.viewDevices)
}

/** Only platform staff add/delete plots and devices, link controllers, create/delete farms. */
export function canManageFarmStructure(user) {
  return isStaff(user)
}

/** Subscriptions, payments, discounts, income reports: the Owner, or an Admin the Owner allowed. */
export function canManageSubscriptions(user) {
  return user?.role === 'OWNER' || (user?.role === 'ADMIN' && Boolean(user.canManageSubscriptions))
}

/** Audit log: staff see everything, a Client sees their own farm's entries. */
export function canViewAudit(user, farmId) {
  if (isStaff(user)) return true
  return user?.role === 'CLIENT' && canAccessFarm(user, farmId)
}

/**
 * Can the user see this plot at all (dashboard, monitoring)? Staff and the
 * farm's Client see every plot of the farm; a Member only plots they were
 * given any access to. `plot` needs { id, farmId }.
 */
export function canSeePlot(user, plot) {
  if (!plot || !canAccessFarm(user, plot.farmId)) return false
  if (user.role !== 'MEMBER') return true
  return Boolean(user.plotAccess?.some((a) => a.plotId === plot.id))
}

/** Per-plot permissions as the UI needs them (all true for staff and the Client). */
export function plotPermissions(user, plot) {
  return Object.fromEntries(PLOT_PERMISSIONS.map((p) => [p, hasPlotPermission(user, plot, p)]))
}

/**
 * Farm-level irrigation actions that touch every plot (stop all, re-sync the
 * controller): staff and the farm's Client only.
 */
export function canControlWholeFarm(user, farmId) {
  return canAccessFarm(user, farmId) && user.role !== 'MEMBER'
}

/** Farm settings (name, location, max run time): staff and the farm's Client. */
export function canEditFarmSettings(user, farmId) {
  return canAccessFarm(user, farmId) && user.role !== 'MEMBER'
}
