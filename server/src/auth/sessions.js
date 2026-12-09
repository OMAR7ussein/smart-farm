import { prisma } from '../db.js'
import { config } from '../config.js'
import { hashToken, randomToken, signAccessToken } from './tokens.js'

export const REFRESH_COOKIE = 'sf_refresh'
const DAY_MS = 24 * 60 * 60 * 1000
// Two tabs refreshing at the same moment both present the same token; the
// loser sees it already rotated. Within this window that is treated as a
// harmless race, not as a stolen token being replayed.
const ROTATION_RACE_MS = 30_000

export function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: config.REFRESH_TOKEN_TTL_DAYS * DAY_MS,
  }
}

async function createRefreshToken(userId, req) {
  const token = randomToken()
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * DAY_MS),
      userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
      ip: req.ip ?? null,
    },
  })
  return token
}

/** Starts a session: returns the access token and sets the refresh cookie. */
export async function startSession(user, req, res) {
  const refresh = await createRefreshToken(user.id, req)
  res.cookie(REFRESH_COOKIE, refresh, refreshCookieOptions())
  return signAccessToken(user)
}

/**
 * Exchanges a refresh token for a new one (rotation). Returns the user id,
 * or null if the token is unknown, expired or already used. Presenting an
 * already-rotated token outside the race window means it was stolen and
 * replayed, so every session of that user is revoked.
 */
export async function rotateRefreshToken(token, req, res) {
  const row = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(token) } })
  if (!row) return null

  if (row.revokedAt) {
    if (Date.now() - row.revokedAt.getTime() > ROTATION_RACE_MS) {
      await revokeAllSessions(row.userId)
      req.log?.warn({ userId: row.userId }, 'Refresh token reuse detected — all sessions revoked')
    }
    return null
  }
  if (row.expiresAt <= new Date()) return null

  // Only one concurrent request can win this update.
  const { count } = await prisma.refreshToken.updateMany({
    where: { id: row.id, revokedAt: null },
    data: { revokedAt: new Date() },
  })
  if (count === 0) return null

  const next = await createRefreshToken(row.userId, req)
  res.cookie(REFRESH_COOKIE, next, refreshCookieOptions())
  return row.userId
}

export async function revokeRefreshToken(token) {
  if (!token) return
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  })
}

export async function revokeAllSessions(userId) {
  await prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })
}

export function clearRefreshCookie(res) {
  const { maxAge: _maxAge, ...options } = refreshCookieOptions()
  res.clearCookie(REFRESH_COOKIE, options)
}
