import { prisma } from '../db.js'
import { config } from '../config.js'
import { verifyAccessToken } from '../auth/tokens.js'
import { HttpError } from './errors.js'

// What every authenticated request carries in req.user.
export const userWithAccess = {
  include: {
    plotAccess: { select: { plotId: true, viewReports: true, controlIrrigation: true, editPlots: true } },
    farm: { select: { id: true, name: true, active: true } },
  },
}

/**
 * Requires a valid `Authorization: Bearer <access token>`. The user is
 * re-loaded from the database on every request, so a disabled account, a
 * role change or a password change takes effect immediately (tokenVersion).
 */
export async function authenticate(req, res, next) {
  const user = await loadUserFromToken(req)
  // A temporary password must be replaced before the account can do anything.
  if (user.mustChangePassword) throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED')
  req.user = user
  req.log = req.log?.child({ userId: user.id })
  next()
}

/**
 * Same as authenticate, but also lets in a user who still has a temporary
 * password. Used only by GET /auth/me and POST /me/password.
 */
export async function authenticateAllowingPasswordChange(req, res, next) {
  req.user = await loadUserFromToken(req)
  req.log = req.log?.child({ userId: req.user.id })
  next()
}

async function loadUserFromToken(req) {
  const header = req.get('authorization') ?? ''
  const [scheme, token] = header.split(' ')
  if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'UNAUTHENTICATED')

  const payload = verifyAccessToken(token)
  if (!payload?.sub) throw new HttpError(401, 'TOKEN_INVALID')

  const user = await prisma.user.findUnique({ where: { id: payload.sub }, ...userWithAccess })
  if (!user || user.tokenVersion !== payload.tv) throw new HttpError(401, 'TOKEN_INVALID')
  if (!user.active) throw new HttpError(403, 'ACCOUNT_DISABLED')
  return user
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) throw new HttpError(403, 'FORBIDDEN')
    next()
  }
}

/**
 * For the cookie-authenticated endpoints (refresh, logout): reject requests
 * whose Origin isn't the web app, on top of SameSite=Strict, as CSRF defence.
 * Non-browser clients send no Origin and are allowed.
 */
export function requireTrustedOrigin(req, res, next) {
  const origin = req.get('origin')
  if (origin && !config.corsOrigins.includes(origin)) throw new HttpError(403, 'ORIGIN_NOT_ALLOWED')
  next()
}
