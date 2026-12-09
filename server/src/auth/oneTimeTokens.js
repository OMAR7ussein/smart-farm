import { prisma } from '../db.js'
import { config } from '../config.js'
import { hashToken, randomToken } from './tokens.js'

const TTL_MS = {
  INVITE: () => config.INVITE_TTL_DAYS * 24 * 60 * 60 * 1000,
  PASSWORD_RESET: () => config.PASSWORD_RESET_TTL_MIN * 60 * 1000,
}

/** Creates a single-use emailed token, invalidating any earlier unused one of the same type. */
export async function createOneTimeToken(userId, type) {
  const token = randomToken()
  await prisma.$transaction([
    prisma.authToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.authToken.create({
      data: { userId, type, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + TTL_MS[type]()) },
    }),
  ])
  return token
}

/** Returns the token row (with its user) if valid and unused, else null. Does not consume it. */
export async function findValidToken(token, type) {
  const row = await prisma.authToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } })
  if (!row || row.type !== type || row.usedAt || row.expiresAt <= new Date()) return null
  if (!row.user.active) return null
  return row
}

/** Marks the token used; returns false if another request consumed it first. */
export async function consumeToken(id) {
  const { count } = await prisma.authToken.updateMany({ where: { id, usedAt: null }, data: { usedAt: new Date() } })
  return count === 1
}


/** Makes every unused invite / reset link of this user stop working. */
export async function invalidateOneTimeTokens(userId) {
  await prisma.authToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } })
}
