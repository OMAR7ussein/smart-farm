// Validates req.body / req.params / req.query against zod schemas and
// replaces them with the parsed (trimmed, coerced, stripped) values, so route
// handlers only ever see data that passed validation. Unknown keys are
// dropped by zod's default object parsing.
//
// Express 5 makes req.query a getter, so the parsed query goes to req.validQuery.
export function validate({ body, params, query } = {}) {
  return (req, res, next) => {
    if (params) req.params = params.parse(req.params)
    if (query) req.validQuery = query.parse(req.query)
    if (body) req.body = body.parse(req.body ?? {})
    next()
  }
}
