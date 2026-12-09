/**
 * A translated message for an API error. Validation errors carry a more
 * precise code in their details (e.g. PASSWORD_TOO_SHORT) when the server has one.
 */
export function errorText(t, err) {
  const known = (code) => {
    if (!code) return null
    const s = t(`errors.${code}`)
    return s !== `errors.${code}` ? s : null
  }
  if (err?.code === 'VALIDATION_FAILED') {
    for (const d of err.details ?? []) {
      const s = known(d.message)
      if (s) return s
    }
  }
  return known(err?.code) ?? t('errors.default')
}
