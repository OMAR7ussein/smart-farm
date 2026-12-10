import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api/client'
import { useLoad } from '../api/useLoad'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { isStaff } from '../shell/access'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { useChartTheme } from '../ui/chart'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { Field, Segmented } from '../ui/Field'
import { MoistureMeter } from '../ui/MoistureMeter'
import { Notice } from '../ui/Notice'
import { Empty, LoadError, Loading, PageHeader, Section } from '../ui/Page'
import { RunsTable } from '../ui/RunsTable'
import { Table, THead, Td, Th, Tr } from '../ui/Table'
import { errorText } from '../ui/errors'

// Plots of the farm: current reading of each, and for one selected plot its
// moisture history and last irrigation runs. Name / crop / threshold can be
// edited by staff, the Client and Members with editPlots on the plot; adding,
// removing and the relay channel are staff only.
export function Plots() {
  const { user } = useAuth()
  const { farm, readOnly } = useFarm()
  const { t } = useI18n()
  const staff = isStaff(user)
  const { data: plots, error, reload, setData } = useLoad(
    () => (farm ? api(`/farms/${farm.id}/plots`).then((d) => d.plots) : Promise.resolve([])),
    [farm?.id],
    { live: { farmId: farm?.id, types: ['telemetry', 'run'] } },
  )
  const [selectedId, setSelectedId] = useState(null)
  const [editing, setEditing] = useState(null) // plot, or {} for a new one
  const [removing, setRemoving] = useState(null)

  if (!farm) return <Empty>{t('farms.noFarm')}</Empty>
  if (error && !plots) return <LoadError error={error} onRetry={reload} />
  if (!plots) return <Loading />

  const selected = plots.find((p) => p.id === selectedId) ?? plots[0] ?? null
  const saved = (plot) => {
    setData((list) => {
      const rest = list.filter((p) => p.id !== plot.id)
      return [...rest, plot].sort((a, b) => a.channel - b.channel)
    })
    setSelectedId(plot.id)
  }

  return (
    <>
      <PageHeader
        title={t('plots.title')}
        sub={farm.name}
        actions={staff && <Button onClick={() => setEditing({})}>{t('plots.add')}</Button>}
      />

      {plots.length === 0 ? (
        <Empty>{staff ? t('plots.noneStaff') : t('plots.none')}</Empty>
      ) : (
        <div className="flex flex-col gap-6">
          <Section title={t('plots.list')} aside={<span className="num">{plots.length}</span>} flush>
            <Table minWidth={720}>
              <THead>
                <Th>{t('plots.col.plot')}</Th>
                <Th>{t('plots.col.moisture')}</Th>
                <Th>{t('plots.col.threshold')}</Th>
                <Th>{t('plots.col.sensor')}</Th>
                <Th>{t('plots.col.lastReading')}</Th>
                <Th end>
                  <span className="sr-only">{t('common.actions')}</span>
                </Th>
              </THead>
              <tbody>
                {plots.map((p) => (
                  <PlotRow
                    key={p.id}
                    plot={p}
                    active={selected?.id === p.id}
                    onSelect={() => setSelectedId(p.id)}
                    onEdit={p.permissions.editPlots && !readOnly ? () => setEditing(p) : null}
                    onRemove={staff ? () => setRemoving(p) : null}
                  />
                ))}
              </tbody>
            </Table>
          </Section>
          {selected && <PlotDetail key={selected.id} plot={selected} />}
        </div>
      )}

      {editing && (
        <PlotForm
          plot={editing.id ? editing : null}
          farmId={farm.id}
          staff={staff}
          takenChannels={plots.filter((p) => p.id !== editing.id).map((p) => p.channel)}
          onClose={() => setEditing(null)}
          onSaved={(p) => {
            saved(p)
            setEditing(null)
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={t('plots.removeTitle', { name: removing?.name })}
        body={t('plots.removeBody')}
        confirmLabel={t('common.delete')}
        danger
        onConfirm={async () => {
          await api(`/plots/${removing.id}`, { method: 'DELETE' })
          setData((list) => list.filter((p) => p.id !== removing.id))
        }}
      />
    </>
  )
}

function PlotRow({ plot: p, active, onSelect, onEdit, onRemove }) {
  const { t, fmt } = useI18n()
  return (
    <Tr className={active ? 'bg-primary-soft/60' : 'hover:bg-surface-2/60'}>
      <Td>
        <button type="button" onClick={onSelect} className="flex items-center gap-3 text-start">
          <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-line-strong text-xs font-bold text-ink-2">
            {fmt.number(p.channel)}
          </span>
          <span className="min-w-0">
            <span className="block font-semibold hover:underline">{p.name}</span>
            <span className="block text-xs text-muted">{p.crop}</span>
          </span>
        </button>
      </Td>
      <Td>
        <div className="flex items-center gap-3">
          <span className="num w-10 font-semibold">{p.moisture === null ? '—' : t('common.percent', { value: fmt.number(p.moisture) })}</span>
          <MoistureMeter value={p.moisture} threshold={p.moistureThreshold} className="w-28" />
        </div>
      </Td>
      <Td className="num text-ink-2">{t('common.percent', { value: fmt.number(p.moistureThreshold) })}</Td>
      <Td>{p.sensorConnected ? <span className="text-ink-2">{t('plots.sensorOk')}</span> : <Badge tone="bad">{t('plots.sensorDown')}</Badge>}</Td>
      <Td className="num text-sm text-ink-2">{fmt.relative(p.lastReadingAt)}</Td>
      <Td end>
        <div className="flex justify-end gap-1">
          {onEdit && (
            <Button variant="quiet" size="sm" onClick={onEdit}>
              {t('common.edit')}
            </Button>
          )}
          {onRemove && (
            <Button variant="quiet" size="sm" onClick={onRemove} className="text-bad hover:text-bad">
              {t('common.delete')}
            </Button>
          )}
        </div>
      </Td>
    </Tr>
  )
}

function PlotDetail({ plot }) {
  const { t, fmt } = useI18n()
  const [days, setDays] = useState(7)
  const canReport = plot.permissions.viewReports
  const readings = useLoad(() => (canReport ? api(`/plots/${plot.id}/readings?days=${days}`) : Promise.resolve(null)), [plot.id, days, canReport])
  const runs = useLoad(
    () => (canReport ? api(`/farms/${plot.farmId}/runs?plotId=${plot.id}&limit=10`).then((d) => d.runs) : Promise.resolve([])),
    [plot.id, canReport],
    { live: { farmId: plot.farmId, types: ['run'] } },
  )

  if (!canReport) {
    return (
      <Section title={plot.name}>
        <Empty>{t('plots.noReportAccess')}</Empty>
      </Section>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <Section
        title={t('plots.moistureOf', { name: plot.name })}
        aside={<Segmented size="sm" value={days} onChange={setDays} label={t('reports.period')} options={[7, 14, 30].map((d) => [d, t('reports.days', { n: fmt.number(d) })])} />}
      >
        {readings.error ? <LoadError error={readings.error} onRetry={readings.reload} /> : <MoistureChart points={readings.data?.points} threshold={plot.moistureThreshold} days={days} />}
      </Section>
      <Section title={t('plots.lastRuns')} flush>
        {runs.error ? <LoadError error={runs.error} onRetry={runs.reload} /> : runs.data ? <RunsTable runs={runs.data} showPlot={false} /> : <Loading />}
      </Section>
    </div>
  )
}

export function MoistureChart({ points, threshold, days, height = 220 }) {
  const { t, fmt } = useI18n()
  const ch = useChartTheme()
  if (!points) return <div style={{ height }} />
  if (!points.length) return <Empty className="py-6">{t('plots.noReadings')}</Empty>
  const data = points.map((p) => ({ t: new Date(p.t).getTime(), v: p.moisture }))
  const tickFmt = (v) => (days > 7 ? fmt.date(v) : fmt.date(v, { weekday: 'short', hour: '2-digit', hourCycle: 'h23' }))
  return (
    <div style={{ height }} dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid {...ch.grid} />
          <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={tickFmt} {...ch.xAxis} />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => t('common.percent', { value: fmt.number(v) })} {...ch.yAxis} />
          {threshold !== undefined && <ReferenceLine y={threshold} stroke={ch.c['warn-fill']} strokeDasharray="4 3" strokeWidth={1} />}
          <Tooltip {...ch.tooltip} labelFormatter={(v) => fmt.dateTime(v)} formatter={(v) => [t('common.percent', { value: fmt.number(v, 1) }), t('plots.moisture')]} />
          <Line dataKey="v" stroke={ch.c.water} strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

function PlotForm({ plot, farmId, staff, takenChannels, onClose, onSaved }) {
  const { t } = useI18n()
  const [form, setForm] = useState({
    name: plot?.name ?? '',
    crop: plot?.crop ?? '',
    moistureThreshold: plot?.moistureThreshold ?? 35,
    moistureTarget: plot?.moistureTarget ?? 55,
    channel: plot?.channel ?? nextChannel(takenChannels),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const channelTaken = takenChannels.includes(Number(form.channel))

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body = {
      name: form.name.trim(),
      crop: form.crop.trim(),
      moistureThreshold: Number(form.moistureThreshold),
      moistureTarget: Number(form.moistureTarget),
    }
    if (staff) body.channel = Number(form.channel)
    try {
      const d = plot
        ? await api(`/plots/${plot.id}`, { method: 'PATCH', body })
        : await api(`/farms/${farmId}/plots`, { method: 'POST', body })
      onSaved(d.plot)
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
      title={plot ? t('plots.editTitle', { name: plot.name }) : t('plots.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="plot-form" disabled={busy || channelTaken}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="plot-form" onSubmit={submit} className="grid grid-cols-2 gap-4">
        <Field label={t('plots.name')} value={form.name} onChange={set('name')} required maxLength={100} className="col-span-2" />
        <Field label={t('plots.crop')} value={form.crop} onChange={set('crop')} required maxLength={100} className="col-span-2" />
        <Field
          label={t('plots.threshold')}
          hint={t('plots.thresholdHint')}
          type="number"
          min={5}
          max={95}
          value={form.moistureThreshold}
          onChange={set('moistureThreshold')}
          required
        />
        <Field
          label={t('plots.target')}
          hint={t('plots.targetHint')}
          type="number"
          min={5}
          max={95}
          value={form.moistureTarget}
          onChange={set('moistureTarget')}
          required
        />
        {staff && (
          <Field
            label={t('plots.channel')}
            hint={channelTaken ? null : t('plots.channelHint')}
            error={channelTaken ? t('errors.CHANNEL_TAKEN') : null}
            type="number"
            min={1}
            max={64}
            value={form.channel}
            onChange={set('channel')}
            required
            className="col-span-2"
          />
        )}
        {error && (
          <Notice tone="bad" className="col-span-2">
            {errorText(t, error)}
          </Notice>
        )}
      </form>
    </Dialog>
  )
}

function nextChannel(taken) {
  for (let c = 1; c <= 64; c += 1) if (!taken.includes(c)) return c
  return 1
}
