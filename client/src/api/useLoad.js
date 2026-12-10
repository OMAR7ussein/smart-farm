import { useCallback, useEffect, useRef, useState } from 'react'
import { apiBlob } from './client'
import { onLive } from './realtime'

const LIVE_THROTTLE_MS = 1000

/**
 * Loads data for a page. `load` is an async function; it runs again when
 * `deps` change and on reload(). Old responses never overwrite newer ones.
 * Optional `refreshMs` re-loads in the background (no loading flash).
 * Optional `live: { farmId, types: ['telemetry', 'run', …] }` re-loads when
 * the server announces a matching change for that farm (at most once a second).
 */
export function useLoad(load, deps, { refreshMs, live } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const seq = useRef(0)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps)

  const reload = useCallback(
    async (quiet = true) => {
      const n = ++seq.current
      if (!quiet) setState((s) => ({ ...s, loading: true }))
      try {
        const data = await run()
        if (n === seq.current) setState({ data, error: null, loading: false })
      } catch (error) {
        if (n === seq.current) setState((s) => ({ data: s.data, error, loading: false }))
      }
    },
    [run],
  )

  useEffect(() => {
    setState({ data: null, error: null, loading: true })
    reload()
    if (!refreshMs) return undefined
    const id = setInterval(() => reload(), refreshMs)
    return () => clearInterval(id)
  }, [reload, refreshMs])

  const liveFarm = live?.farmId
  const liveTypes = live?.types?.join(',')
  useEffect(() => {
    if (!liveTypes) return undefined
    const types = new Set([...liveTypes.split(','), 'resync'])
    let last = 0
    let timer = null
    const off = onLive(({ type, data }) => {
      if (!types.has(type) || (liveFarm && data.farmId && data.farmId !== liveFarm)) return
      if (timer) return
      const wait = Math.max(0, last + LIVE_THROTTLE_MS - Date.now())
      timer = setTimeout(() => {
        timer = null
        last = Date.now()
        reload()
      }, wait)
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [reload, liveFarm, liveTypes])

  const setData = useCallback((fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })), [])
  return { ...state, reload, setData }
}

/** Starts a file download from an API path (keeps the auth header). */
export async function download(path, fallbackName) {
  const { blob, filename } = await apiBlob(path)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename ?? fallbackName
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
