import { Router } from 'express'
import { prisma } from '../db.js'
import { verifyAccessToken } from '../auth/tokens.js'
import { authenticate, userWithAccess } from '../middleware/auth.js'
import { canAccessFarm, canSeePlot } from '../auth/permissions.js'
import { logger } from '../logger.js'

// Live updates to the website over Server-Sent Events (GET /api/events).
//
// The server pushes small notices ("telemetry for farm F", "run on plot P
// finished", "new alert" …); the page then reloads what it shows through the
// normal API, so every permission check stays in one place. A notice reaches
// a user only if they can see that farm, and for plot notices that plot.
//
// A stream lives at most until its access token expires (the browser then
// reconnects with a fresh one), and the user is re-read every minute, so a
// disabled account or removed permission stops the stream / its notices.

const clients = new Set()
const KEEPALIVE_MS = 25_000
const RECHECK_MS = 60_000

/** True if `user` may receive the notice. */
export function canReceive(user, event) {
  if (!canAccessFarm(user, event.farmId)) return false
  if (event.plotId && !canSeePlot(user, { id: event.plotId, farmId: event.farmId })) return false
  if (event.onlyUserId && event.onlyUserId !== user.id) return false
  return true
}

/**
 * Sends a notice to everyone allowed to see it.
 * `event`: { type, farmId, plotId?, onlyUserId?, data? }; only `type`,
 * `farmId`, `plotId` and `data` are sent.
 */
export function emit(event) {
  const body = JSON.stringify({ farmId: event.farmId, plotId: event.plotId ?? null, ...event.data })
  for (const c of clients) {
    if (!canReceive(c.user, event)) continue
    if (event.type === 'alert' && c.user.notificationPrefs?.inApp === false) {
      // Still refresh the lists, without the pop-up.
      c.write(`event: alert\ndata: ${JSON.stringify({ farmId: event.farmId, plotId: event.plotId ?? null, quiet: true })}\n\n`)
      continue
    }
    c.write(`event: ${event.type}\ndata: ${body}\n\n`)
  }
}

export function connectedClients() {
  return clients.size
}

/** Closes every stream (server shutdown). */
export function closeAll() {
  for (const c of clients) c.close()
}

export const eventsRouter = Router()

eventsRouter.get('/', authenticate, (req, res) => {
  const [, token] = (req.get('authorization') ?? '').split(' ')
  const exp = verifyAccessToken(token)?.exp
  res.status(200)
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // no proxy buffering (nginx/Caddy)
  })
  res.flushHeaders()

  const client = {
    user: req.user,
    write: (chunk) => res.write(chunk),
    close: () => res.end(),
  }
  clients.add(client)
  res.write(`retry: 3000\nevent: ready\ndata: {}\n\n`)

  const keepalive = setInterval(() => res.write(': keepalive\n\n'), KEEPALIVE_MS)
  const recheck = setInterval(async () => {
    try {
      const fresh = await prisma.user.findUnique({ where: { id: client.user.id }, ...userWithAccess })
      if (!fresh || !fresh.active || fresh.tokenVersion !== client.user.tokenVersion) return res.end()
      client.user = fresh
    } catch (err) {
      logger.warn({ err }, 'realtime: user re-check failed')
    }
  }, RECHECK_MS)
  // Ends when the access token does; the browser reconnects with a new one.
  const expiry = exp ? setTimeout(() => res.end(), Math.max(exp * 1000 - Date.now(), 1000)) : null

  req.on('close', () => {
    clients.delete(client)
    clearInterval(keepalive)
    clearInterval(recheck)
    if (expiry) clearTimeout(expiry)
  })
})
