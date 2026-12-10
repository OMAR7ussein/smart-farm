import { useEffect, useMemo, useState } from 'react'
import { ThemeContext } from './theme'

// Light / dark / follow the system. The choice is kept in localStorage so the
// login page already has it, and on the account once signed in.
const KEY = 'sf.theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')

export function ThemeProvider({ children }) {
  const [preference, setPreference] = useState(() => localStorage.getItem(KEY) ?? 'SYSTEM')
  const [systemDark, setSystemDark] = useState(media.matches)

  useEffect(() => {
    const listener = (e) => setSystemDark(e.matches)
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [])

  const resolved = preference === 'SYSTEM' ? (systemDark ? 'dark' : 'light') : preference.toLowerCase()

  useEffect(() => {
    document.documentElement.dataset.theme = resolved
  }, [resolved])

  const value = useMemo(
    () => ({
      preference,
      resolved,
      setPreference(p) {
        localStorage.setItem(KEY, p)
        setPreference(p)
      },
    }),
    [preference, resolved],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
