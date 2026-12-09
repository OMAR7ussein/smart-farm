import { assertWritable } from '../services/subscriptions.js'

// When a Client's subscription has expired (past the grace period), the
// website is read-only for that Client and their farm's Members: every write
// is refused with 403 SUBSCRIPTION_EXPIRED. Reading stays possible, and
// stopping irrigation is always allowed (safety). The Pi itself is never
// affected: schedules and automatic irrigation keep running.
// Own profile / password (/api/me) and paying (/api/subscription) are not
// behind this gate.

const READ = new Set(['GET', 'HEAD', 'OPTIONS'])
// Matched on the full URL: req.path is relative to wherever the middleware is mounted.
const SAFETY = [/^\/api\/plots\/[^/]+\/irrigation\/stop\/?$/, /^\/api\/farms\/[^/]+\/irrigation\/stop-all\/?$/]

/** Mount after authenticate. */
export function requireWritableSubscription() {
  return async (req, res, next) => {
    if (READ.has(req.method)) return next()
    const path = req.originalUrl.split('?')[0]
    if (SAFETY.some((re) => re.test(path))) return next()
    await assertWritable(req.user)
    next()
  }
}
