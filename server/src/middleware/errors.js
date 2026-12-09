import { ZodError } from 'zod'

// An error a route can throw on purpose to send a specific status code and a
// stable, machine-readable `code` the client translates into the user's
// language (the server never sends user-facing sentences).
export class HttpError extends Error {
  constructor(status, code, details) {
    super(code)
    this.status = status
    this.code = code
    this.details = details
  }
}

export function notFound(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND' } })
}

// Express recognises an error handler by its four parameters, so `next` must
// stay in the signature even though it isn't called.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, details: err.details } })
  }
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_FAILED',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    })
  }
  // Body-parser rejects malformed JSON with err.type set.
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON' } })
  }
  // File uploads (multer): too big, too many files, unexpected field.
  if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: { code: 'FILE_TOO_LARGE' } })
    return res.status(400).json({ error: { code: 'UPLOAD_INVALID', details: { reason: err.code } } })
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE' } })
  }
  // Database constraint races that slipped past the route's own checks.
  if (err.name === 'PrismaClientKnownRequestError') {
    if (err.code === 'P2002') return res.status(409).json({ error: { code: 'CONFLICT' } })
    if (err.code === 'P2025') return res.status(404).json({ error: { code: 'NOT_FOUND' } })
  }

  req.log?.error({ err }, 'Unhandled error')
  res.status(500).json({ error: { code: 'INTERNAL_ERROR' } })
}
