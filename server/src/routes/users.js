import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../db.js'
import { authenticate } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { HttpError } from '../middleware/errors.js'
import { email, idParams, language, name, password, plotAccessList, role as roleSchema, uuid } from '../validation/common.js'
import { canAccessFarm, canManageUser, canViewUser, creatableRoles, isStaff } from '../auth/permissions.js'
import { serializeUser } from '../auth/serialize.js'
import { createOneTimeToken, invalidateOneTimeTokens } from '../auth/oneTimeTokens.js'
import { hashPassword } from '../auth/passwords.js'
import { revokeAllSessions } from '../auth/sessions.js'
import { sendInviteEmail, sendPasswordResetEmail } from '../services/emails.js'
import { audit } from '../services/audit.js'
import { requireWritableSubscription } from '../middleware/subscriptionGate.js'

// Account management (Users page).
// Who can do what is decided only by auth/permissions.js.
export const usersRouter = Router()
usersRouter.use(authenticate)

// Members never manage accounts; a Client only while their farm is enabled.
usersRouter.use((req, res, next) => {
  const u = req.user
  if (isStaff(u)) return next()
  if (u.role === 'CLIENT' && canAccessFarm(u, u.farmId)) return next()
  throw new HttpError(403, 'FORBIDDEN')
})
// An expired subscription makes managing Members read-only too.
usersRouter.use(requireWritableSubscription())

const include = {
  plotAccess: { select: { plotId: true, viewReports: true, controlIrrigation: true, editPlots: true } },
  farm: { select: { id: true, name: true, active: true } },
}

const assignableRole = z.enum(['ADMIN', 'CLIENT', 'MEMBER'])

/**
 * Checks the role-dependent fields of a create/update against the actor's
 * rights and returns them normalised. Throws HttpError on any violation.
 */
async function checkRoleFields(actor, { role, farmId, viewDevices, plotAccess, canManageSubscriptions }) {
  if (role === 'ADMIN') {
    if (farmId) throw new HttpError(400, 'FARM_NOT_ALLOWED_FOR_ROLE')
    if (viewDevices || plotAccess?.length) throw new HttpError(400, 'FIELD_NOT_ALLOWED_FOR_ROLE')
    if (canManageSubscriptions && actor.role !== 'OWNER') throw new HttpError(403, 'OWNER_ONLY')
    return { farmId: null, viewDevices: false, plotAccess: [], canManageSubscriptions: Boolean(canManageSubscriptions) }
  }

  if (canManageSubscriptions) throw new HttpError(400, 'FIELD_NOT_ALLOWED_FOR_ROLE')
  if (!farmId) throw new HttpError(400, 'FARM_REQUIRED')
  if (actor.role === 'CLIENT' && farmId !== actor.farmId) throw new HttpError(403, 'FORBIDDEN')
  const farm = await prisma.farm.findUnique({ where: { id: farmId }, select: { id: true } })
  if (!farm) throw new HttpError(404, 'FARM_NOT_FOUND')

  if (role === 'CLIENT') {
    if (viewDevices || plotAccess?.length) throw new HttpError(400, 'FIELD_NOT_ALLOWED_FOR_ROLE')
    return { farmId, viewDevices: false, plotAccess: [], canManageSubscriptions: false }
  }

  // MEMBER: every plot must belong to this farm, each listed once.
  const list = plotAccess ?? []
  const ids = list.map((a) => a.plotId)
  if (new Set(ids).size !== ids.length) throw new HttpError(400, 'DUPLICATE_PLOT')
  if (ids.length) {
    const found = await prisma.plot.count({ where: { id: { in: ids }, farmId } })
    if (found !== ids.length) throw new HttpError(400, 'PLOT_NOT_IN_FARM')
  }
  return { farmId, viewDevices: Boolean(viewDevices), plotAccess: list, canManageSubscriptions: false }
}

async function loadVisibleTarget(req) {
  const target = await prisma.user.findUnique({ where: { id: req.params.id }, include })
  // 404 rather than 403 for accounts the actor may not even see.
  if (!target || !canViewUser(req.user, target)) throw new HttpError(404, 'USER_NOT_FOUND')
  return target
}

async function loadManageableTarget(req) {
  const target = await loadVisibleTarget(req)
  if (!canManageUser(req.user, target)) throw new HttpError(403, 'FORBIDDEN')
  return target
}

// ───────────────────────────── list / get ─────────────────────────────

usersRouter.get(
  '/',
  validate({ query: z.object({ farmId: uuid.optional(), role: roleSchema.optional() }) }),
  async (req, res) => {
    const actor = req.user
    const where =
      actor.role === 'CLIENT'
        ? { farmId: actor.farmId, role: 'MEMBER' }
        : { ...(req.validQuery.farmId && { farmId: req.validQuery.farmId }), ...(req.validQuery.role && { role: req.validQuery.role }) }
    const users = await prisma.user.findMany({ where, include, orderBy: [{ role: 'asc' }, { createdAt: 'asc' }] })
    res.json({ users: users.map((u) => serializeUser(u, actor)) })
  },
)

usersRouter.get('/:id', validate({ params: idParams }), async (req, res) => {
  res.json({ user: serializeUser(await loadVisibleTarget(req), req.user) })
})

// ─────────────────────────────── create ───────────────────────────────
// Two ways to create an account:
// - no `temporaryPassword`: an invite email; the user chooses their own password.
// - `temporaryPassword`: no email is sent; the creator hands the password over
//   in person and the user must replace it at first sign-in (mustChangePassword).
// The temporary password is never returned, logged or stored in plain text.

usersRouter.post(
  '/',
  validate({
    body: z
      .object({
        name,
        email,
        role: assignableRole,
        farmId: uuid.optional(),
        language: language.optional(),
        viewDevices: z.boolean().optional(),
        plotAccess: plotAccessList.optional(),
        canManageSubscriptions: z.boolean().optional(),
        temporaryPassword: password.optional(),
      })
      .strict(),
  }),
  async (req, res) => {
    const actor = req.user
    const body = req.body
    if (!creatableRoles(actor).includes(body.role)) throw new HttpError(403, 'ROLE_NOT_ALLOWED')
    const farmId = actor.role === 'CLIENT' ? (body.farmId ?? actor.farmId) : body.farmId
    const fields = await checkRoleFields(actor, { ...body, farmId })

    if (await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } })) {
      throw new HttpError(409, 'EMAIL_TAKEN')
    }

    const user = await prisma.user.create({
      data: {
        name: body.name,
        email: body.email,
        role: body.role,
        farmId: fields.farmId,
        viewDevices: fields.viewDevices,
        canManageSubscriptions: fields.canManageSubscriptions,
        language: body.language ?? actor.language,
        createdById: actor.id,
        ...(body.temporaryPassword && {
          passwordHash: await hashPassword(body.temporaryPassword),
          mustChangePassword: true,
        }),
        plotAccess: { create: fields.plotAccess },
      },
      include,
    })

    let emailSent = false
    if (!body.temporaryPassword) {
      const token = await createOneTimeToken(user.id, 'INVITE')
      emailSent = await sendInviteEmail(user, actor, token)
    }
    await audit(req, {
      action: 'user.create',
      farmId: user.farmId,
      entityType: 'user',
      entityId: user.id,
      details: {
        email: user.email,
        role: user.role,
        method: body.temporaryPassword ? 'temporary_password' : 'invite',
        viewDevices: fields.viewDevices,
        plotAccess: fields.plotAccess,
        canManageSubscriptions: fields.canManageSubscriptions,
      },
    })
    res.status(201).json({ user: serializeUser(user, actor), emailSent })
  },
)

// ─────────────────────────────── update ───────────────────────────────

usersRouter.patch(
  '/:id',
  validate({
    params: idParams,
    body: z
      .object({
        name,
        email,
        active: z.boolean(),
        role: assignableRole,
        farmId: uuid.nullable(),
        viewDevices: z.boolean(),
        plotAccess: plotAccessList,
        canManageSubscriptions: z.boolean(),
      })
      .partial()
      .strict(),
  }),
  async (req, res) => {
    const actor = req.user
    const target = await loadManageableTarget(req)
    const body = req.body

    // Only the Owner may change an Admin's subscriptions permission.
    if ('canManageSubscriptions' in body && actor.role !== 'OWNER') throw new HttpError(403, 'OWNER_ONLY')
    const newRole = body.role ?? target.role
    if (newRole !== target.role && !creatableRoles(actor).includes(newRole)) throw new HttpError(403, 'ROLE_NOT_ALLOWED')
    // A Client can never move a member to another farm.
    if (actor.role === 'CLIENT' && 'farmId' in body && body.farmId !== target.farmId) throw new HttpError(403, 'FORBIDDEN')

    const roleChanged = newRole !== target.role
    const farmId = 'farmId' in body ? body.farmId : newRole === 'ADMIN' ? null : target.farmId
    const farmChanged = farmId !== target.farmId
    const fields = await checkRoleFields(actor, {
      role: newRole,
      farmId,
      viewDevices: body.viewDevices ?? (newRole === 'MEMBER' && !roleChanged ? target.viewDevices : false),
      // Keep existing plot access unless it was sent, the farm changed or the role changed.
      plotAccess: body.plotAccess ?? (newRole === 'MEMBER' && !roleChanged && !farmChanged ? target.plotAccess : []),
      canManageSubscriptions:
        body.canManageSubscriptions ?? (newRole === 'ADMIN' && !roleChanged ? target.canManageSubscriptions : false),
    })

    if (body.email && body.email !== target.email) {
      if (await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } })) {
        throw new HttpError(409, 'EMAIL_TAKEN')
      }
    }

    // Sign the user out everywhere when they lose access or their access changes shape.
    const signOut = body.active === false || roleChanged || farmChanged

    const user = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: {
          ...(body.name !== undefined && { name: body.name }),
          ...(body.email !== undefined && { email: body.email }),
          ...(body.active !== undefined && { active: body.active }),
          role: newRole,
          farmId: fields.farmId,
          viewDevices: fields.viewDevices,
          canManageSubscriptions: fields.canManageSubscriptions,
          ...(signOut && { tokenVersion: { increment: 1 } }),
        },
      })
      // Plot access is replaced as a whole.
      await tx.plotAccess.deleteMany({ where: { userId: target.id } })
      await tx.plotAccess.createMany({
        data: fields.plotAccess.map(({ plotId, viewReports, controlIrrigation, editPlots }) => ({
          userId: target.id,
          plotId,
          viewReports,
          controlIrrigation,
          editPlots,
        })),
      })
      return tx.user.findUnique({ where: { id: target.id }, include })
    })
    if (signOut) await revokeAllSessions(user.id)

    // Record what changed (before → after), with permission changes under their own action.
    const changes = {}
    for (const key of ['name', 'email', 'active', 'role', 'farmId', 'viewDevices', 'canManageSubscriptions']) {
      if (user[key] !== target[key]) changes[key] = { from: target[key], to: user[key] }
    }
    const before = JSON.stringify(sortAccess(target.plotAccess))
    const after = JSON.stringify(sortAccess(user.plotAccess))
    if (before !== after) changes.plotAccess = { from: sortAccess(target.plotAccess), to: sortAccess(user.plotAccess) }

    const permissionKeys = ['role', 'farmId', 'viewDevices', 'canManageSubscriptions', 'plotAccess', 'active']
    if (Object.keys(changes).length) {
      await audit(req, {
        action: Object.keys(changes).some((k) => permissionKeys.includes(k)) ? 'user.permissions.update' : 'user.update',
        farmId: user.farmId ?? target.farmId,
        entityType: 'user',
        entityId: user.id,
        details: { email: user.email, changes },
      })
    }
    res.json({ user: serializeUser(user, actor) })
  },
)

function sortAccess(list = []) {
  return [...list]
    .map(({ plotId, viewReports, controlIrrigation, editPlots }) => ({ plotId, viewReports, controlIrrigation, editPlots }))
    .sort((a, b) => a.plotId.localeCompare(b.plotId))
}

// ─────────────────────────────── delete ───────────────────────────────

usersRouter.delete('/:id', validate({ params: idParams }), async (req, res) => {
  const target = await loadManageableTarget(req)
  await prisma.user.delete({ where: { id: target.id } })
  await audit(req, {
    action: 'user.delete',
    farmId: target.farmId,
    entityType: 'user',
    entityId: target.id,
    details: { email: target.email, role: target.role },
  })
  res.status(204).end()
})

// ─────────────────────── invite / password emails ───────────────────────

usersRouter.post('/:id/resend-invite', validate({ params: idParams }), async (req, res) => {
  const target = await loadManageableTarget(req)
  if (target.passwordHash) throw new HttpError(409, 'INVITE_ALREADY_ACCEPTED')
  if (!target.active) throw new HttpError(409, 'ACCOUNT_DISABLED')
  const token = await createOneTimeToken(target.id, 'INVITE')
  const emailSent = await sendInviteEmail(target, req.user, token)
  await audit(req, { action: 'user.invite.resend', farmId: target.farmId, entityType: 'user', entityId: target.id })
  res.json({ emailSent })
})

// The account owner gets a reset link by email (see temporary-password below for users without email).
usersRouter.post('/:id/send-password-reset', validate({ params: idParams }), async (req, res) => {
  const target = await loadManageableTarget(req)
  if (!target.passwordHash) throw new HttpError(409, 'INVITE_PENDING')
  if (!target.active) throw new HttpError(409, 'ACCOUNT_DISABLED')
  const token = await createOneTimeToken(target.id, 'PASSWORD_RESET')
  const emailSent = await sendPasswordResetEmail(target, token)
  await audit(req, { action: 'user.password.reset.send', farmId: target.farmId, entityType: 'user', entityId: target.id })
  res.json({ emailSent })
})

// For users without email: the manager sets a temporary password and hands it
// over in person. All the user's sessions end, any pending invite/reset link
// stops working, and the user must choose a new password at next sign-in.
usersRouter.post(
  '/:id/temporary-password',
  validate({ params: idParams, body: z.object({ temporaryPassword: password }).strict() }),
  async (req, res) => {
    const target = await loadManageableTarget(req)
    await prisma.user.update({
      where: { id: target.id },
      data: {
        passwordHash: await hashPassword(req.body.temporaryPassword),
        mustChangePassword: true,
        tokenVersion: { increment: 1 },
      },
    })
    await revokeAllSessions(target.id)
    await invalidateOneTimeTokens(target.id)
    await audit(req, { action: 'user.password.set_temporary', farmId: target.farmId, entityType: 'user', entityId: target.id })
    res.status(204).end()
  },
)
