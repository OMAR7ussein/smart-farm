import { createContext, useContext, useEffect, useMemo, useState } from 'react'

// Light / dark / follow the system. The choice is kept in localStorage so the
// login page already has it, and on the account once signed in.
const ThemeContext = createContext(null)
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

export function useTheme() {
  return useContext(ThemeContext)
}

/** Current values of the palette variables, for charts (SVG attributes can't use var()). */
export function useThemeColors(names) {
  const { resolved } = useTheme()
  return useMemo(() => {
    const style = getComputedStyle(document.documentElement)
    return Object.fromEntries(names.map((n) => [n, style.getPropertyValue(`--${n}`).trim()]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved, names.join()])
}
