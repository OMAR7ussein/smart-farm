import { getAccessToken, refreshSession } from './client'

// Live updates from the server (GET /api/events, Server-Sent Events).
// Read with fetch rather than EventSource so the access token goes in the
// Authorization header. The stream ends when the token expires; it is then
// renewed and the stream reopened. On a network error it retries with a
// growing pause (3 s … 30 s).
//
// Events: telemetry | controller | run | command | alert, each with
// { farmId, plotId, … }. Pages reload their data through the API when one
// concerns them (see useLoad's `live` option).

const listeners = new Set()

/** fn({ type, data }) for every event. Returns the unsubscribe function. */
export function onLive(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function dispatch(type, data) {
  for (const fn of listeners) {
    try {
      fn({ type, data })
    } catch (err) {
      console.error(err)
    }
  }
}

/** Opens the stream until stop() is called (sign-out / unmount). */
export function startLive() {
  let stopped = false
  let controller = null
  let pause = 3000
  let timer = null

  async function connect() {
    if (stopped) return
    controller = new AbortController()
    let opened = false
    try {
      let res = await fetch('/api/events', { headers: authHeader(), signal: controller.signal })
      if (res.status === 401 && (await refreshSession())) {
        res = await fetch('/api/events', { headers: authHeader(), signal: controller.signal })
      }
      if (!res.ok || !res.body) throw new Error(`events ${res.status}`)
      opened = true
      pause = 3000
      // Something may have changed while we were not listening.
      dispatch('resync', {})
      await read(res.body.getReader())
    } catch (err) {
      if (stopped || err.name === 'AbortError') return
      if (!opened) pause = Math.min(pause * 2, 30_000)
    }
    if (stopped) return
    // A normal end (token expired): renew right away. An error: wait.
    timer = setTimeout(connect, opened ? 0 : pause)
  }

  connect()
  return () => {
    stopped = true
    clearTimeout(timer)
    controller?.abort()
  }
}

function authHeader() {
  const token = getAccessToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function read(reader) {
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return
    buffer += decoder.decode(value, { stream: true })
    const blocks = buffer.split('\n\n')
    buffer = blocks.pop()
    for (const block of blocks) {
      let type = 'message'
      let data = ''
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) type = line.slice(7)
        else if (line.startsWith('data: ')) data += line.slice(6)
      }
      if (!data || type === 'ready') continue
      try {
        dispatch(type, JSON.parse(data))
      } catch {
        // ignore a malformed event
      }
    }
  }
}
