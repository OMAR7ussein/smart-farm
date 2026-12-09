import { beforeEach, describe, expect, it } from 'vitest'
import { PASSWORD, createUser, login, newApp, prisma, request, resetDb, testOutbox, tokenFromLastEmail } from './helpers.js'

let app
beforeEach(async () => {
  await resetDb()
  app = newApp()
})

describe('login', () => {
  it('returns an access token, the user (without secrets) and an httpOnly refresh cookie', async () => {
    const owner = await createUser('OWNER')
    const res = await request(app).post('/api/auth/login').send({ email: owner.email.toUpperCase(), password: PASSWORD })
    expect(res.status).toBe(200)
    expect(res.body.accessToken).toBeTypeOf('string')
    expect(res.body.user).toMatchObject({ id: owner.id, role: 'OWNER' })
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|tokenVersion/)
    const cookie = res.headers['set-cookie'].join(';')
    expect(cookie).toMatch(/sf_refresh=/)
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/SameSite=Strict/)
  })

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const user = await createUser('CLIENT')
    const wrong = await request(app).post('/api/auth/login').send({ email: user.email, password: 'nope-nope' })
    const unknown = await request(app).post('/api/auth/login').send({ email: 'ghost@test.local', password: 'nope-nope' })
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(wrong.body).toEqual(unknown.body)
  })

  it('refuses disabled accounts (only after a correct password)', async () => {
    const user = await createUser('MEMBER', { active: false })
    expect((await request(app).post('/api/auth/login').send({ email: user.email, password: 'wrong-pass' })).status).toBe(401)
    const res = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD })
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED')
  })

  it('refuses an invited user who has not set a password yet', async () => {
    const user = await createUser('MEMBER', { passwordHash: null })
    expect((await request(app).post('/api/auth/login').send({ email: user.email, password: '' })).status).toBe(400)
    expect((await request(app).post('/api/auth/login').send({ email: user.email, password: 'anything1' })).status).toBe(401)
  })

  it('rate-limits repeated failures on one account', async () => {
    const user = await createUser('CLIENT')
    for (let i = 0; i < 5; i++) {
      expect((await request(app).post('/api/auth/login').send({ email: user.email, password: 'bad-password' })).status).toBe(401)
    }
    const blocked = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD })
    expect(blocked.status).toBe(429)
  })

  it('validates input', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email', password: 'x' })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('VALIDATION_FAILED')
  })
})

describe('access tokens', () => {
  it('protects /me', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401)
    expect((await request(app).get('/api/auth/me').set('Authorization', 'Bearer garbage')).status).toBe(401)
  })

  it('rejects a token signed with another secret or with alg "none"', async () => {
    const user = await createUser('OWNER')
    const { default: jwt } = await import('jsonwebtoken')
    const forged = jwt.sign({ sub: user.id, tv: 0 }, 'another-secret-another-secret-another-secret', {
      issuer: 'smart-farm',
      audience: 'smart-farm-web',
    })
    const none = jwt.sign({ sub: user.id, tv: 0, iss: 'smart-farm', aud: 'smart-farm-web' }, '', { algorithm: 'none' })
    for (const t of [forged, none]) {
      expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${t}`)).status).toBe(401)
    }
  })

  it('stops working as soon as the account is disabled', async () => {
    const user = await createUser('CLIENT')
    const { token } = await login(app, user.email)
    await prisma.user.update({ where: { id: user.id }, data: { active: false } })
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(403)
  })
})

describe('refresh and logout', () => {
  it('rotates the refresh cookie; the old one stops working', async () => {
    const user = await createUser('ADMIN')
    const { cookie } = await login(app, user.email)
    const first = await request(app).post('/api/auth/refresh').set('Cookie', cookie)
    expect(first.status).toBe(200)
    expect(first.body.accessToken).toBeTypeOf('string')
    const newCookie = first.headers['set-cookie']
    expect(newCookie.join()).not.toEqual(cookie.join())

    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401)
    expect((await request(app).post('/api/auth/refresh').set('Cookie', newCookie)).status).toBe(200)
  })

  it('revokes every session when an old refresh token is replayed later (theft)', async () => {
    const user = await createUser('ADMIN')
    const { cookie } = await login(app, user.email)
    const rotated = await request(app).post('/api/auth/refresh').set('Cookie', cookie)
    // Pretend the rotation happened long ago, then replay the stolen old token.
    await prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: { not: null } }, data: { revokedAt: new Date(Date.now() - 60_000) } })
    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401)
    expect((await request(app).post('/api/auth/refresh').set('Cookie', rotated.headers['set-cookie'])).status).toBe(401)
  })

  it('rejects refresh from a foreign Origin (CSRF)', async () => {
    const user = await createUser('ADMIN')
    const { cookie } = await login(app, user.email)
    const res = await request(app).post('/api/auth/refresh').set('Cookie', cookie).set('Origin', 'https://evil.example')
    expect(res.status).toBe(403)
  })

  it('logout revokes the session', async () => {
    const user = await createUser('ADMIN')
    const { cookie } = await login(app, user.email)
    expect((await request(app).post('/api/auth/logout').set('Cookie', cookie)).status).toBe(204)
    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401)
  })
})

describe('change own password', () => {
  it('requires the current password, then signs out other sessions', async () => {
    const user = await createUser('MEMBER')
    const a = await login(app, user.email)
    const b = await login(app, user.email)

    const wrong = await request(app)
      .post('/api/me/password')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ currentPassword: 'not-it-1', newPassword: 'brand-new-password' })
    expect(wrong.status).toBe(400)
    expect(wrong.body.error.code).toBe('CURRENT_PASSWORD_WRONG')

    const ok = await request(app)
      .post('/api/me/password')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ currentPassword: PASSWORD, newPassword: 'brand-new-password' })
    expect(ok.status).toBe(200)

    // Old access tokens and the other session's refresh token are dead; the new token works.
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${a.token}`)).status).toBe(401)
    expect((await request(app).post('/api/auth/refresh').set('Cookie', b.cookie)).status).toBe(401)
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${ok.body.accessToken}`)).status).toBe(200)
    await login(app, user.email, 'brand-new-password')
  })

  it('enforces the password policy', async () => {
    const user = await createUser('MEMBER')
    const { token } = await login(app, user.email)
    const short = await request(app)
      .post('/api/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: PASSWORD, newPassword: 'short' })
    expect(short.status).toBe(400)
  })
})

describe('forgot / reset password', () => {
  it('always answers 202 and only emails existing accounts', async () => {
    const user = await createUser('CLIENT')
    expect((await request(app).post('/api/auth/forgot-password').send({ email: 'ghost@test.local' })).status).toBe(202)
    expect(testOutbox).toHaveLength(0)
    expect((await request(app).post('/api/auth/forgot-password').send({ email: user.email })).status).toBe(202)
    expect(testOutbox).toHaveLength(1)
  })

  it('resets with the emailed token once, and signs out old sessions', async () => {
    const user = await createUser('CLIENT')
    const session = await login(app, user.email)
    await request(app).post('/api/auth/forgot-password').send({ email: user.email })
    const token = tokenFromLastEmail(user.email)

    expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'a-fresh-password' })).status).toBe(200)
    expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'again-password' })).status).toBe(400)
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${session.token}`)).status).toBe(401)
    await login(app, user.email, 'a-fresh-password')
  })

  it('sends the email in the user’s language', async () => {
    const ar = await createUser('CLIENT', { language: 'AR' })
    const en = await createUser('CLIENT', { language: 'EN' })
    await request(app).post('/api/auth/forgot-password').send({ email: ar.email })
    await request(app).post('/api/auth/forgot-password').send({ email: en.email })
    expect(testOutbox[0].html).toMatch(/dir="rtl"/)
    expect(testOutbox[0].subject).toMatch(/[؀-ۿ]/)
    expect(testOutbox[1].html).toMatch(/dir="ltr"/)
  })
})

describe('settings (/me)', () => {
  it('saves language, theme and notification preferences', async () => {
    const user = await createUser('MEMBER')
    const { token } = await login(app, user.email)
    const res = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ language: 'EN', theme: 'DARK', notificationPrefs: { weeklyReport: true } })
    expect(res.status).toBe(200)
    expect(res.body.user).toMatchObject({
      language: 'EN',
      theme: 'DARK',
      notificationPrefs: { email: true, inApp: true, weeklyReport: true },
    })
  })

  it('cannot change role or other protected fields', async () => {
    const user = await createUser('MEMBER')
    const { token } = await login(app, user.email)
    const res = await request(app).patch('/api/me').set('Authorization', `Bearer ${token}`).send({ role: 'OWNER' })
    expect(res.status).toBe(400)
    expect((await prisma.user.findUnique({ where: { id: user.id } })).role).toBe('MEMBER')
  })

  it('new users default to Arabic', async () => {
    const user = await prisma.user.create({ data: { email: 'x@test.local', name: 'X', role: 'MEMBER' } })
    expect(user.language).toBe('AR')
  })
})
