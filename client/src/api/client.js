// The one place that talks to the server. The access token lives only in
// memory; the refresh token is an httpOnly cookie the browser sends to
// /api/auth/refresh by itself. A 401 triggers one refresh and one retry.

let accessToken = null
let refreshing = null
let onSessionEnded = () => {}

export class ApiError extends Error {
  constructor(status, code, details) {
    super(code)
    this.status = status
    this.code = code
    this.details = details
  }
}

export function setAccessToken(token) {
  accessToken = token
}

export function getAccessToken() {
  return accessToken
}

/** Called when the session can't be renewed (signed out elsewhere, expired). */
export function onSessionEnd(fn) {
  onSessionEnded = fn
}

/** Renews the access token from the refresh cookie. Concurrent callers share one request. */
export function refreshSession() {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    .then(async (res) => {
      if (!res.ok) return null
      const data = await res.json()
      accessToken = data.accessToken
      return data
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

export async function api(path, { method = 'GET', body, retry = true } = {}) {
  const headers = {}
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json'
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    credentials: 'include',
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  })

  if (res.status === 401 && retry && accessToken) {
    if (await refreshSession()) return api(path, { method, body, retry: false })
    accessToken = null
    onSessionEnded()
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'NETWORK_ERROR', data?.error?.details)
  return data
}

/** A binary response (exports, payment screenshots) with the same auth and refresh rules. */
export async function apiBlob(path, retry = true) {
  const headers = accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
  const res = await fetch(`/api${path}`, { headers, credentials: 'include' })
  if (res.status === 401 && retry && accessToken) {
    if (await refreshSession()) return apiBlob(path, false)
    accessToken = null
    onSessionEnded()
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new ApiError(res.status, data?.error?.code ?? 'NETWORK_ERROR', data?.error?.details)
  }
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? null
  return { blob: await res.blob(), filename }
}
