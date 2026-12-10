import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import { useLoad } from '../api/useLoad'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { Badge, Dot } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { Field, Segmented } from '../ui/Field'
import { MoistureMeter } from '../ui/MoistureMeter'
import { Notice } from '../ui/Notice'
import { Empty, LoadError, Loading, PageHeader, Section } from '../ui/Page'
import { RunsTable } from '../ui/RunsTable'
import { Tabs } from '../ui/Tabs'
import { errorText } from '../ui/errors'
import { Schedules } from './Schedules'

// Irrigation control of one farm, in two tabs (?tab=schedules opens the second):
// - Control. Per plot (controlIrrigation): the mode (manual / automatic /
//   timed), start, stop, and the latest runs. Manual / timed plots start with
//   an amount or a duration; an automatic plot has its start-below / target
//   moisture, and "start" waters it now in pulses up to the target.
// - Scheduled irrigation.
// Stop all: staff and the Client. While the subscription is read-only only
// stopping works. Updated live (valves, runs, acks); a slow refresh covers the rest.
const REFRESH_MS = 60_000

export function Irrigation() {
  const { user } = useAuth()
  const { farm: picked, readOnly } = useFarm()
  const { t, fmt } = useI18n()
  const { data, error, reload, setData } = useLoad(
    async () => {
      if (!picked) return null
      const [farm, plots] = await Promise.all([api(`/farms/${picked.id}`), api(`/farms/${picked.id}/plots`)])
      return { farm: farm.farm, plots: plots.plots.filter((p) => p.permissions.controlIrrigation) }
    },
    [picked?.id],
    { refreshMs: REFRESH_MS, live: { farmId: picked?.id, types: ['telemetry', 'controller', 'run', 'command'] } },
  )
  const [starting, setStarting] = useState(null)
  const [stopAll, setStopAll] = useState(false)
  const [message, setMessage] = useState(null)
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'schedules' ? 'schedules' : 'control'

  if (!picked) return <Empty>{t('farms.noFarm')}</Empty>
  if (error && !data) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Loading />

  const { farm, plots } = data
  const online = farm.controller?.status === 'ONLINE'
  const wholeFarm = user.role !== 'MEMBER'
  const runsAnything = plots.some((p) => p.valveOpen || p.activeCycle)
  const updatePlot = (plot) => setData((d) => ({ ...d, plots: d.plots.map((p) => (p.id === plot.id ? plot : p)) }))

  // Automatic plot: no dialog, water now up to its target (in pulses).
  async function autoNow(plot) {
    setMessage(null)
    try {
      await api(`/plots/${plot.id}/irrigation/auto-now`, { method: 'POST' })
      setMessage({ tone: 'ok', text: t('irrigation.autoStartSent', { name: plot.name, value: fmt.number(plot.moistureTarget) }) })
      setTimeout(reload, 1500)
    } catch (err) {
      setMessage({ tone: 'bad', text: errorText(t, err) })
    }
  }

  async function stop(plot) {
    setMessage(null)
    try {
      await api(`/plots/${plot.id}/irrigation/stop`, { method: 'POST' })
      setMessage({ tone: 'ok', text: t('irrigation.stopSent', { name: plot.name }) })
      setTimeout(reload, 1500)
    } catch (err) {
      setMessage({ tone: 'bad', text: errorText(t, err) })
    }
  }

  return (
    <>
      <PageHeader
        title={t('irrigation.title')}
        sub={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{farm.name}</span>
            <span aria-hidden="true" className="text-muted">·</span>
            {farm.controller ? (
              <span className="inline-flex items-center gap-1.5">
                <Dot tone={online ? 'ok' : 'bad'} />
                {t(online ? 'dashboard.controllerOnline' : 'dashboard.controllerOffline')}
              </span>
            ) : (
              <span className="text-muted">{t('dashboard.noController')}</span>
            )}
            <span aria-hidden="true" className="text-muted">·</span>
            <span className="num">{t('irrigation.maxRun', { value: farmMaxRun(t, farm.maxRunS) })}</span>
          </span>
        }
        actions={
          wholeFarm && (
            <Button variant="danger" onClick={() => setStopAll(true)} disabled={!farm.controller}>
              {t('irrigation.stopAll')}
            </Button>
          )
        }
      />

      {message && (
        <Notice tone={message.tone} className="mb-4">
          {message.text}
        </Notice>
      )}
      {!online && farm.controller && <Notice tone="warn" className="mb-4">{t('irrigation.offlineNote')}</Notice>}

      <Tabs
        label={t('irrigation.title')}
        value={tab}
        onChange={(v) => setParams(v === 'schedules' ? { tab: v } : {}, { replace: true })}
        tabs={[
          ['control', t('irrigation.tabs.control')],
          ['schedules', t('irrigation.tabs.schedules')],
        ]}
      />

      {tab === 'schedules' ? (
        <Schedules farm={farm} plots={plots} readOnly={readOnly} />
      ) : (
      <div className="flex flex-col gap-6">
        <Section title={t('irrigation.plots')} flush>
          {plots.length === 0 ? (
            <Empty className="px-4 py-3">{t('irrigation.noPlots')}</Empty>
          ) : (
            <ul>
              {plots.map((p) => (
                <PlotControl
                  key={p.id}
                  plot={p}
                  readOnly={readOnly}
                  canStart={online && !readOnly}
                  onStart={() => (p.irrigationMode === 'AUTOMATIC' ? autoNow(p) : setStarting(p))}
                  onStop={() => stop(p)}
                  onModeSaved={updatePlot}
                />
              ))}
            </ul>
          )}
        </Section>

        <RecentRuns farmId={farm.id} plots={plots} refreshKey={runsAnything} />
      </div>
      )}

      {starting && (
        <StartDialog
          plot={starting}
          farm={farm}
          onClose={() => setStarting(null)}
          onStarted={() => {
            setMessage({ tone: 'ok', text: t('irrigation.startSent', { name: starting.name }) })
            setStarting(null)
            setTimeout(reload, 1500)
          }}
        />
      )}
      <ConfirmDialog
        open={stopAll}
        onClose={() => setStopAll(false)}
        title={t('irrigation.stopAllTitle')}
        body={t('irrigation.stopAllBody')}
        confirmLabel={t('irrigation.stopAll')}
        danger
        onConfirm={async () => {
          await api(`/farms/${farm.id}/irrigation/stop-all`, { method: 'POST' })
          setMessage({ tone: 'ok', text: t('irrigation.stopAllSent') })
          setTimeout(reload, 1500)
        }}
      />
    </>
  )
}

function farmMaxRun(t, s) {
  return s % 60 === 0 ? t('common.minutes', { value: s / 60 }) : t('common.seconds', { value: s })
}

function PlotControl({ plot: p, readOnly, canStart, onStart, onStop, onModeSaved }) {
  const { t, fmt } = useI18n()
  const [mode, setMode] = useState(p.irrigationMode)
  const [minutes, setMinutes] = useState(p.durationMinutes ?? 5)
  const [below, setBelow] = useState(p.moistureThreshold)
  const [target, setTarget] = useState(p.moistureTarget)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const dirty =
    mode !== p.irrigationMode ||
    (mode === 'TIMED' && Number(minutes) !== p.durationMinutes) ||
    (mode === 'AUTOMATIC' && (Number(below) !== p.moistureThreshold || Number(target) !== p.moistureTarget))
  const cycle = p.activeCycle
  const busyPlot = p.valveOpen || Boolean(cycle)

  async function saveMode() {
    setBusy(true)
    setError(null)
    try {
      const body = {
        irrigationMode: mode,
        ...(mode === 'TIMED' && { durationMinutes: Number(minutes) }),
        ...(mode === 'AUTOMATIC' && { moistureThreshold: Number(below), moistureTarget: Number(target) }),
      }
      const d = await api(`/plots/${p.id}/mode`, { method: 'PUT', body })
      onModeSaved(d.plot)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="grid grid-cols-1 gap-x-6 gap-y-3 border-b border-line px-4 py-3 last:border-b-0 md:grid-cols-[minmax(160px,1fr)_minmax(200px,1.2fr)_auto] md:items-center">
      <div className="flex items-center gap-3">
        <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-line-strong text-xs font-bold text-ink-2">
          {fmt.number(p.channel)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{p.name}</p>
          <div className="mt-1 flex items-center gap-2">
            <span className="num w-9 text-sm">{p.moisture === null ? '—' : t('common.percent', { value: fmt.number(p.moisture) })}</span>
            <MoistureMeter value={p.moisture} threshold={p.moistureThreshold} className="max-w-32" />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          size="sm"
          label={t('irrigation.mode')}
          value={mode}
          onChange={readOnly ? () => {} : setMode}
          options={['MANUAL', 'AUTOMATIC', 'TIMED'].map((m) => [m, t(`dashboard.modes.${m}`)])}
        />
        {mode === 'TIMED' && (
          <label className="flex items-center gap-1.5 text-sm text-ink-2">
            <input
              type="number"
              min={1}
              max={60}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              disabled={readOnly}
              aria-label={t('irrigation.minutes')}
              className="num h-8 w-16 rounded-md border border-line-strong bg-surface px-2 text-center"
            />
            {t('irrigation.minutesShort')}
          </label>
        )}
        {mode === 'AUTOMATIC' && (
          <span role="group" aria-label={t('irrigation.autoRangeLabel')} className="flex items-center gap-1.5 text-sm text-ink-2">
            {t('irrigation.startBelow')}
            <PercentInput value={below} onChange={setBelow} disabled={readOnly} label={t('plots.threshold')} />
            {t('irrigation.target')}
            <PercentInput value={target} onChange={setTarget} disabled={readOnly} label={t('plots.target')} />
          </span>
        )}
        {dirty && (
          <Button size="sm" variant="secondary" onClick={saveMode} disabled={busy || readOnly}>
            {t('common.save')}
          </Button>
        )}
        {error && <span className="text-xs text-bad">{errorText(t, error)}</span>}
      </div>

      <div className="flex items-center gap-2 md:justify-end">
        {busyPlot ? (
          <>
            {cycle ? (
              <span className="flex flex-col items-end gap-0.5">
                <Badge tone="water">{t('irrigation.cycleRunning')}</Badge>
                <span className="num text-xs text-muted">
                  {p.valveOpen ? t('irrigation.cyclePulse', { n: fmt.number(cycle.pulses + 1) }) : t('irrigation.soaking')}
                  {' · '}
                  {t('runs.cycle.target', { value: fmt.number(cycle.targetPct ?? p.moistureTarget) })}
                </span>
              </span>
            ) : (
              <Badge tone="water">{t('irrigation.running')}</Badge>
            )}
            <Button variant="danger" size="sm" onClick={onStop}>
              {t('irrigation.stop')}
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            onClick={onStart}
            disabled={!canStart || dirty}
            title={p.irrigationMode === 'AUTOMATIC' ? t('irrigation.autoStartHint', { value: fmt.number(p.moistureTarget) }) : undefined}
          >
            {t('irrigation.start')}
          </Button>
        )}
      </div>
    </li>
  )
}

function PercentInput({ value, onChange, disabled, label }) {
  const { t } = useI18n()
  return (
    <span className="flex items-center gap-0.5">
      <input
        type="number"
        min={5}
        max={95}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-label={label}
        className="num h-8 w-14 rounded-md border border-line-strong bg-surface px-1.5 text-center"
      />
      {t('common.percent', { value: '' })}
    </span>
  )
}

function StartDialog({ plot, farm, onClose, onStarted }) {
  const { t, fmt } = useI18n()
  const [kind, setKind] = useState(plot.irrigationMode === 'TIMED' ? 'duration' : 'liters')
  const [liters, setLiters] = useState(2)
  const [minutes, setMinutes] = useState(plot.irrigationMode === 'TIMED' ? plot.durationMinutes ?? 1 : 1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const durationS = Math.round(Number(minutes) * 60)
  const tooLong = kind === 'duration' && durationS > farm.maxRunS

  async function start() {
    setBusy(true)
    setError(null)
    const body = kind === 'liters' ? { liters: Number(liters) } : kind === 'duration' ? { durationS } : {}
    try {
      await api(`/plots/${plot.id}/irrigation/start`, { method: 'POST', body })
      onStarted()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('irrigation.startTitle', { name: plot.name })}
      width={440}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={start} disabled={busy || tooLong}>
            {t('irrigation.start')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Segmented
          label={t('irrigation.amountKind')}
          value={kind}
          onChange={setKind}
          options={[
            ['liters', t('irrigation.byLiters')],
            ['duration', t('irrigation.byDuration')],
            ['open', t('irrigation.untilStop')],
          ]}
        />
        {kind === 'liters' && (
          <Field label={t('irrigation.liters')} hint={t('irrigation.litersHint')} type="number" min={0.1} max={100} step={0.1} value={liters} onChange={(e) => setLiters(e.target.value)} />
        )}
        {kind === 'duration' && (
          <Field
            label={t('irrigation.minutes')}
            type="number"
            min={0.5}
            step={0.5}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            error={tooLong ? t('irrigation.tooLong', { value: farmMaxRun(t, farm.maxRunS) }) : null}
          />
        )}
        <p className="text-sm text-ink-2">
          {kind === 'open' ? t('irrigation.untilStopNote', { value: farmMaxRun(t, farm.maxRunS) }) : t('irrigation.safetyNote', { value: farmMaxRun(t, farm.maxRunS) })}
        </p>
        {farm.tankPercent !== null && <p className="num text-sm text-muted">{t('irrigation.tankNow', { value: fmt.number(farm.tankPercent) })}</p>}
        {error && <Notice tone="bad">{errorText(t, error)}</Notice>}
      </div>
    </Dialog>
  )
}

function RecentRuns({ farmId, plots, refreshKey }) {
  const { t } = useI18n()
  const plotName = Object.fromEntries(plots.map((p) => [p.id, p.name]))
  const { data, error, reload } = useLoad(() => api(`/farms/${farmId}/runs?limit=15`).then((d) => d.runs), [farmId, refreshKey], {
    refreshMs: REFRESH_MS,
    live: { farmId, types: ['run'] },
  })
  return (
    <Section title={t('irrigation.recent')} flush>
      {error ? <LoadError error={error} onRetry={reload} /> : data ? <RunsTable runs={data} plotName={plotName} /> : <Loading />}
    </Section>
  )
}
