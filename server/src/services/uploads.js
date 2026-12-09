import { randomBytes } from 'node:crypto'
import { mkdir, writeFile, unlink } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from '../config.js'
import { HttpError } from '../middleware/errors.js'

// Payment screenshots, stored in a private folder (UPLOADS_DIR, default
// server/uploads) that is never served as static files: they are only sent
// through an endpoint that checks who is asking.

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const uploadsDir = path.resolve(serverDir, config.UPLOADS_DIR)
const paymentsDir = path.join(uploadsDir, 'payments')

export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024

/**
 * The real type from the file's first bytes (the name and the browser's
 * Content-Type can say anything). Only JPEG, PNG and WebP are accepted.
 */
export function sniffImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: 'png' }
  }
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' }
  }
  return null
}

/** Saves an uploaded screenshot under a random name. Returns { fileName, mime }. */
export async function saveScreenshot(buf) {
  const type = sniffImage(buf)
  if (!type) throw new HttpError(400, 'FILE_TYPE_NOT_ALLOWED')
  await mkdir(paymentsDir, { recursive: true })
  const fileName = `${randomBytes(16).toString('hex')}.${type.ext}`
  // "wx": never overwrite; 0600: readable only by the server's user.
  await writeFile(path.join(paymentsDir, fileName), buf, { flag: 'wx', mode: 0o600 })
  return { fileName, mime: type.mime }
}

const SAFE_NAME = /^[a-f0-9]{32}\.(jpg|png|webp)$/

/** Absolute path of a stored screenshot (only names we generated are accepted). */
export function screenshotPath(fileName) {
  if (!SAFE_NAME.test(fileName)) throw new HttpError(404, 'FILE_NOT_FOUND')
  return path.join(paymentsDir, fileName)
}

export async function deleteScreenshot(fileName) {
  await unlink(screenshotPath(fileName)).catch(() => {})
}
