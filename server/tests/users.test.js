import { beforeEach, describe, expect, it } from 'vitest'
import { createFarm, createUser, login, newApp, prisma, request, resetDb, testOutbox, tokenFromLastEmail } from './helpers.js'

let app, farmA, farmB, owner, admin, admin2, clientA, clientB, memberA, memberB
let as // as.owner(req) etc. → supertest request with that user's token

beforeEach(async () => {
  await resetDb()
  app = newApp()
  farmA = await createFarm('A')
  farmB = await createFarm('B')
  owner = await createUser('OWNER')
  admin = await createUser('ADMIN')
  admin2 = await createUser('ADMIN')
  clientA = await createUser('CLIENT', { farmId: farmA.id })
  clientB = await createUser('CLIENT', { farmId: farmB.id })
  memberA = await createUser('MEMBER', {
    farmId: farmA.id,
    plotAccess: [{ plotId: farmA.plots[0].id, viewReports: true, controlIrrigation: true, editPlots: false }],
  })
  memberB = await createUser('MEMBER', { farmId: farmB.id })

  const tokens = {}
  for (const [k, u] of Object.entries({ owner, admin, admin2, clientA, clientB, memberA, memberB })) {
    tokens[k] = (await login(app, u.email)).token
  }
  const verbs = (token) => ({
    get: (url) => request(app).get(url).set('Authorization', `Bearer ${token}`),
    post: (url, body) => request(app).post(url).set('Authorization', `Bearer ${token}`).send(body),
    patch: (url, body) => request(app).patch(url).set('Authorization', `Bearer ${token}`).send(body),
    delete: (url) => request(app).delete(url).set('Authorization', `Bearer ${token}`),
  })
  as = Object.fromEntries(Object.entries(tokens).map(([k, t]) => [k, verbs(t)]))
})

describe('creating accounts (invite by email)', () => {
  it('Owner creates an Admin, who sets their own password from the invite', async () => {
    const res = await as.owner.post('/api/users', { name: 'New Admin', email: 'NEW.admin@test.local', role: 'ADMIN' })
    expect(res.status).toBe(201)
    expect(res.body.user).toMatchObject({ email: 'new.admin@test.local', role: 'ADMIN', invitePending: true })
    expect(res.body.emailSent).toBe(true)

    const token = tokenFromLastEmail('new.admin@test.local')
    const check = await request(app).post('/api/auth/invite/check').send({ token })
    expect(check.body.email).toBe('new.admin@test.local')

    const accept = await request(app).post('/api/auth/accept-invite').send({ token, password: 'my-own-password' })
    expect(accept.status).toBe(200)
    expect(accept.body.user.invitePending).toBe(false)
    await login(app, 'new.admin@test.local', 'my-own-password')
    // The invite link works only once.
    expect((await request(app).post('/api/auth/accept-invite').send({ token, password: 'other-password' })).status).toBe(400)
  })

  it('only the Owner can create Admins; nobody can create an Owner', async () => {
    expect((await as.admin.post('/api/users', { name: 'x', email: 'x@test.local', role: 'ADMIN' })).status).toBe(403)
    expect((await as.owner.post('/api/users', { name: 'x', email: 'x@test.local', role: 'OWNER' })).status).toBe(400)
  })

  it('Admin creates a Client and a Member for any farm', async () => {
    const c = await as.admin.post('/api/users', { name: 'C', email: 'c@test.local', role: 'CLIENT', farmId: farmB.id })
    expect(c.status).toBe(201)
    const m = await as.admin.post('/api/users', {
      name: 'M',
      email: 'm@test.local',
      role: 'MEMBER',
      farmId: farmB.id,
      viewDevices: true,
      plotAccess: [{ plotId: farmB.plots[1].id, viewReports: true, controlIrrigation: false, editPlots: true }],
    })
    expect(m.status).toBe(201)
    expect(m.body.user.plotAccess).toHaveLength(1)
  })

  it('rejects plot access to another farm’s plots', async () => {
    const res = await as.admin.post('/api/users', {
      name: 'M',
      email: 'm@test.local',
      role: 'MEMBER',
      farmId: farmA.id,
      plotAccess: [{ plotId: farmB.plots[0].id, viewReports: true, controlIrrigation: true, editPlots: true }],
    })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('PLOT_NOT_IN_FARM')
  })

  it('a Client creates Members only, only for their own farm', async () => {
    const ok = await as.clientA.post('/api/users', {
      name: 'Worker',
      email: 'worker@test.local',
      role: 'MEMBER',
      plotAccess: [{ plotId: farmA.plots[2].id, viewReports: true, controlIrrigation: true, editPlots: true }],
    })
    expect(ok.status).toBe(201)
    expect(ok.body.user.farmId).toBe(farmA.id)

    expect((await as.clientA.post('/api/users', { name: 'x', email: 'x1@test.local', role: 'MEMBER', farmId: farmB.id })).status).toBe(403)
    expect((await as.clientA.post('/api/users', { name: 'x', email: 'x2@test.local', role: 'CLIENT' })).status).toBe(403)
  })

  it('Members cannot manage accounts at all', async () => {
    expect((await as.memberA.get('/api/users')).status).toBe(403)
    expect((await as.memberA.post('/api/users', { name: 'x', email: 'x@test.local', role: 'MEMBER' })).status).toBe(403)
  })

  it('rejects duplicate emails and unknown fields', async () => {
    expect((await as.owner.post('/api/users', { name: 'x', email: clientA.email, role: 'CLIENT', farmId: farmA.id })).status).toBe(409)
    expect((await as.owner.post('/api/users', { name: 'x', email: 'y@test.local', role: 'ADMIN', passwordHash: 'x' })).status).toBe(400)
  })
})

describe('listing and seeing accounts', () => {
  it('a Client sees only their farm’s Members', async () => {
    const res = await as.clientA.get('/api/users')
    expect(res.status).toBe(200)
    expect(res.body.users.map((u) => u.id)).toEqual([memberA.id])
  })

  it('other farms’ accounts look like they do not exist (404)', async () => {
    expect((await as.clientA.get(`/api/users/${memberB.id}`)).status).toBe(404)
    expect((await as.clientA.patch(`/api/users/${memberB.id}`, { active: false })).status).toBe(404)
    expect((await as.clientA.delete(`/api/users/${memberB.id}`)).status).toBe(404)
  })

  it('staff see everyone, with a canManage flag', async () => {
    const res = await as.admin.get('/api/users')
    const byId = Object.fromEntries(res.body.users.map((u) => [u.id, u]))
    expect(byId[owner.id].canManage).toBe(false)
    expect(byId[admin2.id].canManage).toBe(false)
    expect(byId[clientB.id].canManage).toBe(true)
  })
})

describe('changing accounts', () => {
  it('nobody can edit, disable or delete the Owner', async () => {
    for (const who of ['owner', 'admin', 'clientA']) {
      const r = await as[who].patch(`/api/users/${owner.id}`, { active: false })
      expect([403, 404]).toContain(r.status)
      const d = await as[who].delete(`/api/users/${owner.id}`)
      expect([403, 404]).toContain(d.status)
    }
    expect((await prisma.user.findUnique({ where: { id: owner.id } })).active).toBe(true)
  })

  it('an Admin cannot touch another Admin; the Owner can', async () => {
    expect((await as.admin.patch(`/api/users/${admin2.id}`, { active: false })).status).toBe(403)
    expect((await as.admin.delete(`/api/users/${admin2.id}`)).status).toBe(403)
    expect((await as.owner.patch(`/api/users/${admin2.id}`, { active: false })).status).toBe(200)
  })

  it('an Admin cannot promote anyone to Admin', async () => {
    expect((await as.admin.patch(`/api/users/${clientB.id}`, { role: 'ADMIN', farmId: null })).status).toBe(403)
  })

  it('only the Owner grants an Admin the subscriptions permission', async () => {
    expect((await as.admin.patch(`/api/users/${clientA.id}`, { canManageSubscriptions: true })).status).toBe(403)
    const res = await as.owner.patch(`/api/users/${admin.id}`, { canManageSubscriptions: true })
    expect(res.status).toBe(200)
    expect(res.body.user.canManageSubscriptions).toBe(true)
  })

  it('a Client edits a Member’s per-plot permissions, and it is audited', async () => {
    const access = [
      { plotId: farmA.plots[0].id, viewReports: true, controlIrrigation: false, editPlots: false },
      { plotId: farmA.plots[1].id, viewReports: true, controlIrrigation: true, editPlots: true },
    ]
    const res = await as.clientA.patch(`/api/users/${memberA.id}`, { plotAccess: access, viewDevices: true })
    expect(res.status).toBe(200)
    expect(res.body.user.viewDevices).toBe(true)
    expect(res.body.user.plotAccess).toHaveLength(2)

    const entry = await prisma.auditLog.findFirst({ where: { action: 'user.permissions.update', entityId: memberA.id } })
    expect(entry).toMatchObject({ actorId: clientA.id, farmId: farmA.id })
    expect(entry.details.changes.plotAccess.to).toHaveLength(2)
  })

  it('a Client cannot move a Member to another farm', async () => {
    expect((await as.clientA.patch(`/api/users/${memberA.id}`, { farmId: farmB.id })).status).toBe(403)
  })

  it('disabling an account signs it out immediately', async () => {
    const { token, cookie } = await login(app, memberA.email)
    expect((await as.clientA.patch(`/api/users/${memberA.id}`, { active: false })).status).toBe(200)
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401)
    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401)
  })

  it('nobody manages their own account here (use /me)', async () => {
    expect((await as.clientA.patch(`/api/users/${clientA.id}`, { name: 'Me' })).status).toBe(403)
  })

  it('a Client of a disabled farm cannot manage Members', async () => {
    await prisma.farm.update({ where: { id: farmA.id }, data: { active: false } })
    expect((await as.clientA.get('/api/users')).status).toBe(403)
  })

  it('sends a reset link; PATCH never takes a password', async () => {
    const res = await as.admin.post(`/api/users/${clientB.id}/send-password-reset`)
    expect(res.status).toBe(200)
    expect(testOutbox.at(-1).to).toBe(clientB.email)
    expect((await as.admin.patch(`/api/users/${clientB.id}`, { password: 'x-password' })).status).toBe(400)
  })

  it('deleting a Member is audited with their email', async () => {
    expect((await as.clientA.delete(`/api/users/${memberA.id}`)).status).toBe(204)
    const entry = await prisma.auditLog.findFirst({ where: { action: 'user.delete' } })
    expect(entry.details.email).toBe(memberA.email)
  })
})

describe('temporary passwords (users without email)', () => {
  const TEMP = 'temp-pass-1234'
  const NEW = 'my-own-password-99'

  it('create with a temporary password: no email, must change it before doing anything', async () => {
    const res = await as.clientA.post('/api/users', {
      name: 'Farm worker',
      email: 'worker@test.local',
      role: 'MEMBER',
      temporaryPassword: TEMP,
    })
    expect(res.status).toBe(201)
    expect(res.body.emailSent).toBe(false)
    expect(res.body.user.mustChangePassword).toBe(true)
    expect(res.body.user.invitePending).toBe(false)
    expect(JSON.stringify(res.body)).not.toContain(TEMP)
    expect(testOutbox.find((m) => m.to === 'worker@test.local')).toBeUndefined()

    // Stored only as a hash.
    const row = await prisma.user.findUnique({ where: { email: 'worker@test.local' } })
    expect(row.passwordHash).not.toContain(TEMP)
    const entry = await prisma.auditLog.findFirst({ where: { action: 'user.create', entityId: row.id } })
    expect(entry.details.method).toBe('temporary_password')
    expect(JSON.stringify(entry.details)).not.toContain(TEMP)

    // Signed in with the temporary password: only /auth/me and /me/password work.
    const { token, user } = await login(app, 'worker@test.local', TEMP)
    expect(user.mustChangePassword).toBe(true)
    const auth = (r) => r.set('Authorization', `Bearer ${token}`)
    expect((await auth(request(app).get('/api/auth/me'))).status).toBe(200)
    const blocked = await auth(request(app).patch('/api/me')).send({ language: 'EN' })
    expect(blocked.status).toBe(403)
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED')

    // Same password again is refused; then the real change.
    const same = await auth(request(app).post('/api/me/password')).send({ currentPassword: TEMP, newPassword: TEMP })
    expect(same.status).toBe(400)
    const changed = await auth(request(app).post('/api/me/password')).send({ currentPassword: TEMP, newPassword: NEW })
    expect(changed.status).toBe(200)
    expect(changed.body.user.mustChangePassword).toBe(false)

    // The old token is dead; the new one works everywhere.
    expect((await auth(request(app).get('/api/auth/me'))).status).toBe(401)
    const ok = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${changed.body.accessToken}`)
      .send({ language: 'EN' })
    expect(ok.status).toBe(200)
  })

  it('temporary passwords follow the normal strength rules', async () => {
    const short = await as.admin.post('/api/users', {
      name: 'X',
      email: 'x@test.local',
      role: 'CLIENT',
      farmId: farmA.id,
      temporaryPassword: 'short',
    })
    expect(short.status).toBe(400)
    const long = await as.admin.post(`/api/users/${clientA.id}/temporary-password`, { temporaryPassword: 'é'.repeat(40) })
    expect(long.status).toBe(400) // 80 bytes > 72
  })

  it('setting a temporary password ends sessions, kills pending links, and is audited', async () => {
    const before = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${(await login(app, memberA.email)).token}`)
    expect(before.status).toBe(200)
    await as.owner.post(`/api/users/${memberA.id}/send-password-reset`)
    const resetToken = tokenFromLastEmail(memberA.email)

    const res = await as.clientA.post(`/api/users/${memberA.id}/temporary-password`, { temporaryPassword: TEMP })
    expect(res.status).toBe(204)
    expect(res.text).toBe('')

    // Old password no longer works, and the emailed reset link is dead.
    expect((await request(app).post('/api/auth/login').send({ email: memberA.email, password: 'correct-horse-battery' })).status).toBe(401)
    const reset = await request(app).post('/api/auth/reset-password').send({ token: resetToken, password: NEW })
    expect(reset.status).toBe(400)
    // No refresh token survives.
    expect(await prisma.refreshToken.count({ where: { userId: memberA.id, revokedAt: null } })).toBe(0)

    const { user } = await login(app, memberA.email, TEMP)
    expect(user.mustChangePassword).toBe(true)
    const entry = await prisma.auditLog.findFirst({ where: { action: 'user.password.set_temporary' } })
    expect(entry.entityId).toBe(memberA.id)
    expect(entry.actorId).toBe(clientA.id)
    expect(JSON.stringify(entry.details ?? {})).not.toContain(TEMP)
  })

  it('a reset link also clears the must-change flag', async () => {
    await as.admin.post(`/api/users/${clientA.id}/temporary-password`, { temporaryPassword: TEMP })
    await request(app).post('/api/auth/forgot-password').send({ email: clientA.email })
    const token = tokenFromLastEmail(clientA.email)
    expect((await request(app).post('/api/auth/reset-password').send({ token, password: NEW })).status).toBe(200)
    expect((await login(app, clientA.email, NEW)).user.mustChangePassword).toBe(false)
  })

  it('same who-can-manage-whom rules as everything else', async () => {
    const body = { temporaryPassword: TEMP }
    expect((await as.admin.post(`/api/users/${owner.id}/temporary-password`, body)).status).toBe(403)
    expect((await as.admin.post(`/api/users/${admin2.id}/temporary-password`, body)).status).toBe(403)
    expect((await as.owner.post(`/api/users/${admin.id}/temporary-password`, body)).status).toBe(204)
    expect((await as.clientA.post(`/api/users/${memberB.id}/temporary-password`, body)).status).toBe(404)
    expect((await as.clientA.post(`/api/users/${clientB.id}/temporary-password`, body)).status).toBe(404)
    expect((await as.memberA.post(`/api/users/${memberA.id}/temporary-password`, body)).status).toBe(403)
    expect((await as.clientB.post(`/api/users/${clientB.id}/temporary-password`, body)).status).toBe(403) // own account: use /me
  })
})
