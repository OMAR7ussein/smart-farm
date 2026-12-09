import { canManageUser } from './permissions.js'

/** The only shape a user ever leaves the API in — never the password hash or token version. */
export function serializeUser(user, actor) {
  const out = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    active: user.active,
    farmId: user.farmId,
    farm: user.farm ? { id: user.farm.id, name: user.farm.name, active: user.farm.active } : null,
    // True until an invited user has set their password.
    invitePending: !user.passwordHash,
    // True while the account still has a temporary password set by someone else.
    mustChangePassword: user.mustChangePassword,
    language: user.language,
    theme: user.theme,
    notificationPrefs: user.notificationPrefs,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  }
  if (user.role === 'MEMBER') {
    out.viewDevices = user.viewDevices
    out.plotAccess = (user.plotAccess ?? []).map(({ plotId, viewReports, controlIrrigation, editPlots }) => ({
      plotId,
      viewReports,
      controlIrrigation,
      editPlots,
    }))
  }
  if (user.role === 'ADMIN') out.canManageSubscriptions = user.canManageSubscriptions
  if (actor) out.canManage = canManageUser(actor, user)
  return out
}
