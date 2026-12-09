import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import { config } from '../config.js'

const ISSUER = 'smart-farm'
const AUDIENCE = 'smart-farm-web'

// Short-lived, stateless access token sent as `Authorization: Bearer …`.
// `tv` must match the user's current tokenVersion (checked on every request).
export function signAccessToken(user) {
  return jwt.sign({ sub: user.id, tv: user.tokenVersion }, config.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: `${config.ACCESS_TOKEN_TTL_MIN}m`,
    issuer: ISSUER,
    audience: AUDIENCE,
  })
}

/** Returns the payload, or null if the token is invalid or expired. */
export function verifyAccessToken(token) {
  try {
    return jwt.verify(token, config.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    })
  } catch {
    return null
  }
}

/** 256-bit random token for refresh cookies and email links. */
export function randomToken() {
  return crypto.randomBytes(32).toString('base64url')
}

/** Only this hash is stored, so a database leak doesn't leak usable tokens. */
export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}
