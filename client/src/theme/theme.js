import { createContext, useContext, useMemo } from 'react'

export const ThemeContext = createContext(null)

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
