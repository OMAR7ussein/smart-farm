import { useI18n } from '../i18n/I18nProvider'
import { useThemeColors } from '../theme/ThemeProvider'

const NAMES = ['water', 'primary', 'warn-fill', 'bad', 'muted', 'line', 'line-strong', 'surface', 'ink', 'ink-2']

/**
 * Shared look of every chart: theme colours, thin lines, 12 px muted axis
 * text, light grid, and RTL handled by reversing the time axis.
 */
export function useChartTheme() {
  const c = useThemeColors(NAMES)
  const { language } = useI18n()
  const rtl = language === 'AR'
  const tick = { fill: c.muted, fontSize: 12, fontFamily: 'inherit' }
  return {
    c,
    rtl,
    grid: { stroke: c.line, strokeDasharray: '0', vertical: false },
    xAxis: { tick, tickLine: false, axisLine: { stroke: c.line }, reversed: rtl, minTickGap: 16 },
    yAxis: { tick, tickLine: false, axisLine: false, orientation: rtl ? 'right' : 'left', width: 48 },
    tooltip: {
      contentStyle: { background: c.surface, border: `1px solid ${c.line}`, borderRadius: 6, fontSize: 13, color: c.ink, fontFamily: 'inherit' },
      labelStyle: { color: c['ink-2'], marginBottom: 2 },
      separator: ' ',
    },
  }
}
