import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { authenticate, authenticateAllowingPasswordChange, userWithAccess } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { language, name, password, theme } from '../validation/common.js'
import { hashPassword, verifyPassword } from '../auth/passwords.js'
import { revokeAllSessions, startSession } from '../auth/sessions.js'
import { serializeUser } from '../auth/serialize.js'
import { audit } from '../services/audit.js'

// The signed-in user's own profile and settings (Profile + Settings pages).
export const meRouter = Router()

const prefs = z
  .object({ email: z.boolean(), inApp: z.boolean(), weeklyReport: z.boolean() })
  .partial()
  .strict()

meRouter.patch(
  '/',
  authenticate,
  validate({ body: z.object({ name, language, theme, notificationPrefs: prefs }).partial().strict() }),
  async (req, res) => {
    const { notificationPrefs, ...rest } = req.body
    const data = { ...rest }
    if (notificationPrefs) data.notificationPrefs = { ...req.user.notificationPrefs, ...notificationPrefs }
    const user = await prisma.user.update({ where: { id: req.user.id }, data, ...userWithAccess })
    res.json({ user: serializeUser(user) })
  },
)

// Every user can change their own password. All other sessions are signed
// out (old tokens stop working); this one gets a fresh session. This is also
// how a user replaces a temporary password (currentPassword = the temporary one).
meRouter.post(
  '/password',
  authenticateAllowingPasswordChange,
  validate({ body: z.object({ currentPassword: z.string().min(1).max(200), newPassword: password }) }),
  async (req, res) => {
    if (!(await verifyPassword(req.body.currentPassword, req.user.passwordHash))) {
      throw new HttpError(400, 'CURRENT_PASSWORD_WRONG')
    }
    if (req.body.newPassword === req.body.currentPassword) throw new HttpError(400, 'PASSWORD_UNCHANGED')
    const user = await prisma.user.update({
      where: { id: req.user.id },
      data: {
        passwordHash: await hashPassword(req.body.newPassword),
        mustChangePassword: false,
        tokenVersion: { increment: 1 },
      },
      ...userWithAccess,
    })
    await revokeAllSessions(user.id)
    await audit(req, { action: 'user.password.change', farmId: user.farmId, entityType: 'user', entityId: user.id })
    const accessToken = await startSession(user, req, res)
    res.json({ accessToken, user: serializeUser(user) })
  },
)
