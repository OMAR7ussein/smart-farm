import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api/client'
import { onLive } from '../api/realtime'
import { useAuth } from '../auth/auth'
import { useI18n } from '../i18n/i18n'
import { useFarm } from '../shell/farm'
import { anyPlot } from '../shell/access'
import { useThemeColors } from '../theme/theme'
import { Badge, Dot } from '../ui/Badge'
import { Button } from '../ui/Button'
import { MoistureMeter } from '../ui/MoistureMeter'
import { SEVERITY_TONE, alertText } from '../ui/alerts'

// Overview of one farm: controller state, every plot's moisture and valve,
// the tank, water used this week and open alerts. Updated live when the
// server announces a change for this farm; a slow refresh covers the rest.
const REFRESH_MS = 60_000
const LIVE_TYPES = new Set(['telemetry', 'controller', 'run', 'alert', 'resync'])

function useOverview(farmId, user) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(() => {
    if (!farmId) return
    Promise.all([
      api(`/farms/${farmId}`),
      api(`/farms/${farmId}/plots`),
      api(`/farms/${farmId}/alerts?status=active&limit=6`),
      anyPlot(user, 'viewReports') ? api(`/farms/${farmId}/reports/summary?days=7`).catch(() => null) : null,
    ]).then(
      ([farm, plots, alerts, summary]) => {
        setData({ farmId, farm: farm.farm, plots: plots.plots, alerts: alerts.alerts, summary })
        setError(null)
      },
      (err) => setError(err),
    )
  }, [farmId, user])

  useEffect(() => {
    load()
    const id = setInterval(load, REFRESH_MS)
    let timer = null
    const off = onLive(({ type, data: d }) => {
      if (!LIVE_TYPES.has(type) || (d.farmId && d.farmId !== farmId) || timer) return
      timer = setTimeout(() => {
        timer = null
        load()
      }, 500)
    })
    return () => {
      clearInterval(id)
      clearTimeout(timer)
      off()
    }
  }, [load, farmId])

  // Data of the previously selected farm is never shown (also when its answer arrives late).
  return { data: data?.farmId === farmId ? data : null, error, reload: load }
}

export function Dashboard() {
  const { user } = useAuth()
  const { farm: picked, loading } = useFarm()
  const { t } = useI18n()
  const { data, error, reload } = useOverview(picked?.id, user)

  if (loading || (!data && !error)) return <p className="text-muted">{t('common.loading')}</p>
  if (error && !data) {
    return (
      <div className="flex items-center gap-3">
        <p className="text-bad">{t('errors.default')}</p>
        <Button variant="secondary" size="sm" onClick={reload}>
          {t('common.retry')}
        </Button>
      </div>
    )
  }

  const { farm, plots, alerts, summary } = data
  const canIrrigate = plots.some((p) => p.permissions.controlIrrigation)
  const plotName = Object.fromEntries(plots.map((p) => [p.id, p.name]))

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
        <div>
          <h1 className="text-xl font-bold">{farm.name}</h1>
          <ControllerLine farm={farm} plots={plots} />
        </div>
        {canIrrigate && (
          <Link to="/irrigation">
            <Button>{t('dashboard.openIrrigation')}</Button>
          </Link>
        )}
      </header>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-6">
          <PlotsTable plots={plots} />
          {summary && <WaterChart summary={summary} />}
        </div>
        <aside className="flex flex-col gap-6">
          <Tank farm={farm} />
          <OpenAlerts alerts={alerts} plotName={plotName} />
        </aside>
      </div>
    </div>
  )
}

function ControllerLine({ farm, plots }) {
  const { t, fmt } = useI18n()
  const c = farm.controller
  const running = plots.filter((p) => p.valveOpen).map((p) => p.name)
  let state
  if (!c) state = <span className="text-muted">{t('dashboard.noController')}</span>
  else
    state = (
      <span className="inline-flex items-center gap-1.5">
        <Dot tone={c.status === 'ONLINE' ? 'ok' : 'bad'} />
        {t(c.status === 'ONLINE' ? 'dashboard.controllerOnline' : 'dashboard.controllerOffline')}
      </span>
    )
  const when = farm.lastTelemetryAt
    ? t('dashboard.lastReading', { time: fmt.relative(farm.lastTelemetryAt) })
    : c?.lastSeenAt
      ? t('dashboard.lastSeen', { time: fmt.relative(c.lastSeenAt) })
      : t('dashboard.noReadings')
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
      {state}
      {c && <span aria-hidden="true" className="text-muted">·</span>}
      {c && <span>{when}</span>}
      {running.length > 0 && (
        <>
          <span aria-hidden="true" className="text-muted max-sm:hidden">·</span>
          <span className="font-semibold text-water-ink max-sm:basis-full">{t('dashboard.irrigating', { plots: running.join('، ') })}</span>
        </>
      )}
    </p>
  )
}

function plotStatus(p) {
  if (!p.lastReadingAt) return null
  if (!p.sensorConnected || p.moisture === null) return { tone: 'bad', key: 'sensorDown' }
  if (p.moisture < p.moistureThreshold) return { tone: 'warn', key: 'needsWater' }
  return { tone: 'ok', key: 'ok' }
}

function PlotsTable({ plots }) {
  const { t, fmt } = useI18n()
  return (
    <section className="rounded-lg border border-line bg-surface">
      <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
        <h2 className="text-md font-bold">{t('dashboard.plots')}</h2>
        <span className="num text-sm text-muted">{fmt.number(plots.length)}</span>
      </div>
      {plots.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted">{t('dashboard.noPlots')}</p>
      ) : (
        <>
        {/* Phones: one compact row per plot instead of a table that scrolls sideways */}
        <ul className="border-t border-line sm:hidden">
          {plots.map((p) => (
            <li key={p.id} className="border-b border-line px-4 py-3 last:border-b-0">
              <div className="flex items-start justify-between gap-3">
                <PlotName plot={p} />
                <span className="num pt-0.5 text-xs text-ink-2">{fmt.relative(p.lastWateredAt)}</span>
              </div>
              <div className="mt-2">
                <MoistureCell plot={p} />
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-sm text-ink-2">
                <span>{t(`dashboard.modes.${p.irrigationMode}`)}</span>
                <span aria-hidden="true" className="text-muted">·</span>
                <ValveState open={p.valveOpen} />
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[640px] border-collapse text-base">
            <thead>
              <tr className="border-y border-line bg-surface-2 text-start text-xs font-semibold text-muted">
                <th className="px-4 py-1.5 text-start font-semibold">{t('dashboard.col.plot')}</th>
                <th className="w-[34%] px-4 py-1.5 text-start font-semibold">{t('dashboard.col.moisture')}</th>
                <th className="px-4 py-1.5 text-start font-semibold">{t('dashboard.col.mode')}</th>
                <th className="px-4 py-1.5 text-start font-semibold">{t('dashboard.col.valve')}</th>
                <th className="px-4 py-1.5 text-end font-semibold">{t('dashboard.col.lastWatered')}</th>
              </tr>
            </thead>
            <tbody>
              {plots.map((p) => (
                <tr key={p.id} className="border-b border-line last:border-b-0 hover:bg-surface-2/50">
                  <td className="px-4 py-2.5"><PlotName plot={p} /></td>
                  <td className="px-4 py-2.5"><MoistureCell plot={p} /></td>
                  <td className="px-4 py-2.5 text-ink-2">{t(`dashboard.modes.${p.irrigationMode}`)}</td>
                  <td className="px-4 py-2.5"><ValveState open={p.valveOpen} /></td>
                  <td className="num px-4 py-2.5 text-end text-sm text-ink-2">{fmt.relative(p.lastWateredAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </section>
  )
}

function PlotName({ plot }) {
  const { fmt } = useI18n()
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-line-strong text-xs font-bold text-ink-2">
        {fmt.number(plot.channel)}
      </span>
      <div className="min-w-0">
        <p className="truncate font-semibold">{plot.name}</p>
        <p className="truncate text-xs text-muted">{plot.crop}</p>
      </div>
    </div>
  )
}

function MoistureCell({ plot }) {
  const { t, fmt } = useI18n()
  const status = plotStatus(plot)
  return (
    <div className="flex items-center gap-3">
      <span className="num w-12 shrink-0 font-semibold">
        {plot.moisture === null ? '—' : t('common.percent', { value: fmt.number(plot.moisture) })}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <MoistureMeter value={plot.moisture} threshold={plot.moistureThreshold} />
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          <span className="num whitespace-nowrap">{t('dashboard.threshold', { value: fmt.number(plot.moistureThreshold) })}</span>
          {status && <Badge tone={status.tone}>{t(`dashboard.status.${status.key}`)}</Badge>}
        </div>
      </div>
    </div>
  )
}

function ValveState({ open }) {
  const { t } = useI18n()
  return open ? <Badge tone="water">{t('dashboard.valve.open')}</Badge> : <span className="text-muted">{t('dashboard.valve.closed')}</span>
}

const CHART_COLORS = ['water', 'muted', 'line', 'surface', 'ink']

function WaterChart({ summary }) {
  const { t, fmt, language } = useI18n()
  const c = useThemeColors(CHART_COLORS)
  const data = summary.daily.map((d) => ({
    day: fmt.date(`${d.date}T12:00:00Z`, { weekday: 'short' }),
    liters: d.liters,
  }))
  const rtl = language === 'AR'
  return (
    <section className="rounded-lg border border-line bg-surface px-4 pt-3 pb-2">
      <div className="flex items-baseline justify-between">
        <h2 className="text-md font-bold">{t('dashboard.water')}</h2>
        <span className="num text-sm text-ink-2">{t('dashboard.waterTotal', { value: fmt.number(summary.totalLiters, 1) })}</span>
      </div>
      <div className="mt-2 h-[180px]" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rtl ? [...data].reverse() : data} margin={{ top: 8, right: rtl ? 4 : 8, left: rtl ? 8 : 4, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={c.line} strokeWidth={1} />
            <XAxis dataKey="day" tickLine={false} axisLine={{ stroke: c.line }} tick={{ fontSize: 12, fill: c.muted, fontFamily: 'inherit' }} />
            <YAxis
              orientation={rtl ? 'right' : 'left'}
              width={44}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
              tick={{ fontSize: 12, fill: c.muted, fontFamily: 'inherit' }}
              tickFormatter={(v) => t('common.liters', { value: fmt.number(v) })}
            />
            <Tooltip
              cursor={{ fill: c.line, opacity: 0.35 }}
              contentStyle={{ background: c.surface, border: `1px solid ${c.line}`, borderRadius: 6, fontSize: 13, color: c.ink }}
              formatter={(v) => [t('common.liters', { value: fmt.number(v, 1) }), '']}
              separator=""
            />
            <Bar dataKey="liters" fill={c.water} barSize={18} radius={[2, 2, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}

function Tank({ farm }) {
  const { t, fmt } = useI18n()
  const pct = farm.tankPercent
  const known = pct !== null && pct !== undefined
  const low = known && pct < 15
  return (
    <section className="rounded-lg border border-line bg-surface p-4">
      <h2 className="text-md font-bold">{t('dashboard.tank')}</h2>
      <div className="mt-3 flex items-end gap-4">
        <div className="relative h-24 w-12 overflow-hidden rounded-sm border border-line-strong bg-surface-2" aria-hidden="true">
          {known && <div className={low ? 'absolute inset-x-0 bottom-0 bg-warn-fill' : 'absolute inset-x-0 bottom-0 bg-water'} style={{ height: `${pct}%` }} />}
          {[25, 50, 75].map((m) => (
            <div key={m} className="absolute inset-x-0 h-px bg-line-strong/70" style={{ bottom: `${m}%` }} />
          ))}
        </div>
        <div className="pb-1">
          <p className={`num text-2xl font-bold ${low ? 'text-warn' : ''}`}>{known ? t('common.percent', { value: fmt.number(pct) }) : '—'}</p>
          <p className="num text-sm text-ink-2">
            {farm.tankLevelCm !== null && farm.tankLevelCm !== undefined ? t('dashboard.tankWater', { value: fmt.number(farm.tankLevelCm, 1) }) : t('dashboard.tankUnknown')}
          </p>
        </div>
      </div>
    </section>
  )
}

function OpenAlerts({ alerts, plotName }) {
  const { t, fmt } = useI18n()
  return (
    <section className="rounded-lg border border-line bg-surface">
      <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
        <h2 className="text-md font-bold">{t('dashboard.alerts')}</h2>
        {alerts.length > 0 && (
          <Link to="/alerts" className="text-sm font-semibold text-primary hover:underline">
            {t('common.viewAll')}
          </Link>
        )}
      </div>
      {alerts.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted">{t('dashboard.noAlerts')}</p>
      ) : (
        <ul className="border-t border-line">
          {alerts.map((a) => (
            <li key={a.id} className="flex items-start gap-2.5 border-b border-line px-4 py-2 last:border-b-0">
              <Dot tone={SEVERITY_TONE[a.severity]} className="mt-2" />
              <div className="min-w-0 flex-1">
                <p className="text-sm">{alertText(t, a, plotName)}</p>
                <p className="num text-xs text-muted">{fmt.relative(a.createdAt)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
