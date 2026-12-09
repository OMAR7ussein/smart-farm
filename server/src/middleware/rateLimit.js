import { rateLimit } from 'express-rate-limit'

const MIN = 60 * 1000

function tooMany(req, res) {
  res.status(429).json({ error: { code: 'TOO_MANY_ATTEMPTS' } })
}

function emailKey(req) {
  return `email:${String(req.body?.email ?? '').trim().toLowerCase()}`
}

// Created per app instance (in createApp), so each test app starts with
// clean counters. In-memory store: fine for one server process; a shared
// store (e.g. Redis) would be needed if the API is ever scaled out.
export function createAuthLimiters() {
  return {
    // Brute force from one address, across any accounts.
    loginByIp: rateLimit({ windowMs: 15 * MIN, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, handler: tooMany }),
    // Guessing one account's password from many addresses. Only failures count.
    loginByEmail: rateLimit({
      windowMs: 15 * MIN,
      limit: 5,
      skipSuccessfulRequests: true,
      keyGenerator: emailKey,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: tooMany,
    }),
    // Forgot-password emails: stop someone flooding an inbox.
    emailByIp: rateLimit({ windowMs: 60 * MIN, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, handler: tooMany }),
    emailByAddress: rateLimit({
      windowMs: 60 * MIN,
      limit: 3,
      keyGenerator: emailKey,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: tooMany,
    }),
    // Token endpoints (reset / invite): stop token guessing.
    tokenByIp: rateLimit({ windowMs: 15 * MIN, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, handler: tooMany }),
  }
}
