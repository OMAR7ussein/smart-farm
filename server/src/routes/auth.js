import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { authenticateAllowingPasswordChange, requireTrustedOrigin, userWithAccess } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { email, password } from '../validation/common.js'
import { hashPassword, verifyPassword } from '../auth/passwords.js'
import { signAccessToken } from '../auth/tokens.js'
import {
  REFRESH_COOKIE,
  clearRefreshCookie,
  revokeAllSessions,
  revokeRefreshToken,
  rotateRefreshToken,
  startSession,
} from '../auth/sessions.js'
import { consumeToken, createOneTimeToken, findValidToken } from '../auth/oneTimeTokens.js'
import { serializeUser } from '../auth/serialize.js'
import { sendPasswordResetEmail } from '../services/emails.js'
import { audit } from '../services/audit.js'

const tokenBody = z.object({ token: z.string().min(20).max(200) })

/**
 * /api/auth — login, token refresh, logout, current user, forgot/reset
 * password, accept invite. `limiters` comes from createAuthLimiters().
 */
export function authRouter(limiters) {
  const router = Router()

  router.post(
    '/login',
    limiters.loginByIp,
    limiters.loginByEmail,
    validate({ body: z.object({ email, password: z.string().min(1).max(200) }) }),
    async (req, res) => {
      const user = await prisma.user.findUnique({ where: { email: req.body.email }, ...userWithAccess })
      const ok = await verifyPassword(req.body.password, user?.passwordHash)
      if (!ok) throw new HttpError(401, 'INVALID_CREDENTIALS')
      // Checked only after the password, so it doesn't reveal which emails exist.
      if (!user.active) throw new HttpError(403, 'ACCOUNT_DISABLED')

      const updated = await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
        ...userWithAccess,
      })
      const accessToken = await startSession(updated, req, res)
      res.json({ accessToken, user: serializeUser(updated) })
    },
  )

  // Uses the httpOnly refresh cookie; returns a new access token and rotates the cookie.
  router.post('/refresh', requireTrustedOrigin, async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE]
    const userId = token ? await rotateRefreshToken(token, req, res) : null
    const user = userId ? await prisma.user.findUnique({ where: { id: userId }, ...userWithAccess }) : null
    if (!user || !user.active) {
      clearRefreshCookie(res)
      throw new HttpError(401, 'SESSION_EXPIRED')
    }
    res.json({ accessToken: signAccessToken(user), user: serializeUser(user) })
  })

  router.post('/logout', requireTrustedOrigin, async (req, res) => {
    await revokeRefreshToken(req.cookies?.[REFRESH_COOKIE])
    clearRefreshCookie(res)
    res.status(204).end()
  })

  // Also answers while the user must still replace a temporary password, so the
  // web app can show the "set a new password" screen.
  router.get('/me', authenticateAllowingPasswordChange, (req, res) => {
    res.json({ user: serializeUser(req.user) })
  })

  // Always answers 202, whether or not the email has an account.
  router.post(
    '/forgot-password',
    limiters.emailByIp,
    limiters.emailByAddress,
    validate({ body: z.object({ email }) }),
    async (req, res) => {
      const user = await prisma.user.findUnique({ where: { email: req.body.email } })
      if (user?.active) {
        const token = await createOneTimeToken(user.id, 'PASSWORD_RESET')
        await sendPasswordResetEmail(user, token)
      }
      res.status(202).json({ ok: true })
    },
  )

  router.post(
    '/reset-password',
    limiters.tokenByIp,
    validate({ body: tokenBody.extend({ password }) }),
    async (req, res) => {
      const row = await findValidToken(req.body.token, 'PASSWORD_RESET')
      if (!row || !(await consumeToken(row.id))) throw new HttpError(400, 'TOKEN_INVALID_OR_EXPIRED')

      await prisma.user.update({
        where: { id: row.userId },
        data: {
          passwordHash: await hashPassword(req.body.password),
          mustChangePassword: false,
          tokenVersion: { increment: 1 },
        },
      })
      await revokeAllSessions(row.userId)
      await audit(
        { user: { id: row.user.id, email: row.user.email }, ip: req.ip },
        { action: 'user.password.reset', farmId: row.user.farmId, entityType: 'user', entityId: row.userId },
      )
      res.json({ ok: true })
    },
  )

  // Lets the "set your password" page show who the invite is for before submitting.
  router.post('/invite/check', limiters.tokenByIp, validate({ body: tokenBody }), async (req, res) => {
    const row = await findValidToken(req.body.token, 'INVITE')
    if (!row) throw new HttpError(400, 'TOKEN_INVALID_OR_EXPIRED')
    res.json({ email: row.user.email, name: row.user.name, language: row.user.language })
  })

  // Sets the invited user's first password and signs them in.
  router.post(
    '/accept-invite',
    limiters.tokenByIp,
    validate({ body: tokenBody.extend({ password }) }),
    async (req, res) => {
      const row = await findValidToken(req.body.token, 'INVITE')
      if (!row || !(await consumeToken(row.id))) throw new HttpError(400, 'TOKEN_INVALID_OR_EXPIRED')

      const user = await prisma.user.update({
        where: { id: row.userId },
        data: { passwordHash: await hashPassword(req.body.password), mustChangePassword: false, lastLoginAt: new Date() },
        ...userWithAccess,
      })
      await audit(
        { user: { id: user.id, email: user.email }, ip: req.ip },
        { action: 'user.invite.accept', farmId: user.farmId, entityType: 'user', entityId: user.id },
      )
      const accessToken = await startSession(user, req, res)
      res.json({ accessToken, user: serializeUser(user) })
    },
  )

  return router
}
