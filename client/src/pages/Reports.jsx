import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api/client'
import { loadReport } from '../api/reports'
import { download, useLoad } from '../api/useLoad'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { Button } from '../ui/Button'
import { useChartTheme } from '../ui/chart'
import { SelectField, Segmented } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { Empty, LoadError, Loading, PageHeader, Section } from '../ui/Page'
import { RunsTable } from '../ui/RunsTable'
import { Table, THead, Td, Th, Tr } from '../ui/Table'
import { errorText } from '../ui/errors'
import { MoistureChart } from './Plots'

// Reports of one farm for the last 7 / 14 / 30 days: water used per day and
// per plot, run results, tank level, moisture of a plot, the run history.
// Only plots the user has viewReports on. Excel / CSV from the server; PDF
// is the browser's print of /reports/print.

export function Reports() {
  const { farm } = useFarm()
  const { t, fmt } = useI18n()
  const [days, setDays] = useState(7)
  const [exportError, setExportError] = useState(null)
  const { data, error, reload } = useLoad(() => (farm ? loadReport(farm.id, days) : Promise.resolve(null)), [farm?.id, days])

  if (!farm) return <Empty>{t('farms.noFarm')}</Empty>

  async function exportFile(format) {
    setExportError(null)
    try {
      await download(`/farms/${farm.id}/reports/export?days=${days}&format=${format}`, `smart-farm-report.${format}`)
    } catch (err) {
      setExportError(err)
    }
  }

  return (
    <>
      <PageHeader
        title={t('reports.title')}
        sub={farm.name}
        actions={
          <>
            <Segmented value={days} onChange={setDays} label={t('reports.period')} options={[7, 14, 30].map((d) => [d, t('reports.days', { n: fmt.number(d) })])} />
            <Button variant="secondary" onClick={() => exportFile('xlsx')}>
              {t('reports.excel')}
            </Button>
            <Button variant="secondary" onClick={() => exportFile('csv')}>
              {t('reports.csv')}
            </Button>
            <Link to={`/reports/print?days=${days}`}>
              <Button variant="secondary">{t('reports.print')}</Button>
            </Link>
          </>
        }
      />
      {exportError && <Notice tone="bad" className="mb-4">{errorText(t, exportError)}</Notice>}
      {error && !data ? <LoadError error={error} onRetry={reload} /> : !data ? <Loading /> : <ReportBody data={data} days={days} farmId={farm.id} />}
    </>
  )
}

function ReportBody({ data, days, farmId }) {
  const { t, fmt } = useI18n()
  const { summary, runs, tank } = data
  const plotName = Object.fromEntries(summary.byPlot.map((p) => [p.plotId, p.name]))
  const r = summary.runsByStatus
  const runCount = Object.values(r).reduce((a, b) => a + b, 0)
  const alertCount = Object.values(summary.alertsByType).reduce((a, b) => a + b, 0)

  if (!summary.byPlot.length) return <Empty>{t('reports.noPlots')}</Empty>

  return (
    <div className="flex flex-col gap-6">
      <Figures
        items={[
          [t('reports.totalWater'), t('common.liters', { value: fmt.number(summary.totalLiters, 1) })],
          [t('reports.perDay'), t('common.liters', { value: fmt.number(summary.totalLiters / days, 1) })],
          [t('reports.runs'), fmt.number(runCount), t('reports.runsDetail', { done: fmt.number(r.DONE ?? 0), stopped: fmt.number(r.STOPPED_EARLY ?? 0), failed: fmt.number(r.FAILED ?? 0), skipped: fmt.number(r.SKIPPED ?? 0) })],
          [t('reports.alerts'), fmt.number(alertCount)],
        ]}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Section title={t('reports.waterPerDay')}>
          <DailyWaterChart daily={summary.daily} />
        </Section>
        <Section title={t('reports.byPlot')} flush>
          <ByPlotTable byPlot={summary.byPlot} total={summary.totalLiters} />
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <PlotMoisture plots={summary.byPlot} days={days} farmId={farmId} />
        <Section title={t('reports.tank')}>
          <TankChart points={tank.points} days={days} />
        </Section>
      </div>

      <Section title={t('reports.history')} aside={runs.length >= 200 && t('reports.historyCut')} flush>
        <RunsTable runs={runs} plotName={plotName} />
      </Section>
    </div>
  )
}

/** One strip of key numbers (not a grid of identical cards). */
export function Figures({ items }) {
  return (
    <dl className="grid grid-cols-2 divide-line rounded-lg border border-line bg-surface md:grid-cols-4 md:divide-x rtl:md:divide-x-reverse">
      {items.map(([label, value, note]) => (
        <div key={label} className="border-line px-4 py-3 max-md:border-b max-md:odd:border-e">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="num mt-0.5 text-xl font-bold">{value}</dd>
          {note && <dd className="num text-xs text-ink-2">{note}</dd>}
        </div>
      ))}
    </dl>
  )
}

export function DailyWaterChart({ daily, height = 240, animate = false }) {
  const { t, fmt } = useI18n()
  const ch = useChartTheme()
  const data = daily.map((d) => ({ label: fmt.date(`${d.date}T12:00:00Z`, daily.length > 7 ? { day: 'numeric', month: 'numeric' } : { weekday: 'short' }), liters: d.liters }))
  return (
    <div style={{ height }} dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid {...ch.grid} />
          <XAxis dataKey="label" interval={daily.length > 14 ? 2 : 0} {...ch.xAxis} />
          <YAxis allowDecimals={false} tickFormatter={(v) => t('common.liters', { value: fmt.number(v) })} {...ch.yAxis} />
          <Tooltip {...ch.tooltip} cursor={{ fill: ch.c.line, opacity: 0.35 }} formatter={(v) => [t('common.liters', { value: fmt.number(v, 1) }), '']} />
          <Bar dataKey="liters" fill={ch.c.water} barSize={daily.length > 14 ? 8 : 16} radius={[2, 2, 0, 0]} isAnimationActive={animate} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function ByPlotTable({ byPlot, total }) {
  const { t, fmt } = useI18n()
  return (
    <Table minWidth={280}>
      <THead>
        <Th>{t('runs.col.plot')}</Th>
        <Th end>{t('reports.water')}</Th>
        <Th end>{t('reports.share')}</Th>
      </THead>
      <tbody>
        {byPlot.map((p) => (
          <Tr key={p.plotId}>
            <Td>{p.name}</Td>
            <Td end className="num">{t('common.liters', { value: fmt.number(p.liters, 1) })}</Td>
            <Td end className="num text-ink-2">{total ? t('common.percent', { value: fmt.number((p.liters / total) * 100) }) : '—'}</Td>
          </Tr>
        ))}
        <Tr className="font-bold">
          <Td>{t('reports.total')}</Td>
          <Td end className="num">{t('common.liters', { value: fmt.number(total, 1) })}</Td>
          <Td />
        </Tr>
      </tbody>
    </Table>
  )
}

function PlotMoisture({ plots, days, farmId }) {
  const { t } = useI18n()
  const [plotId, setPlotId] = useState(plots[0]?.plotId)
  const plot = useLoad(() => api(`/plots/${plotId}`).then((d) => d.plot), [plotId])
  const readings = useLoad(() => api(`/plots/${plotId}/readings?days=${days}`), [plotId, days, farmId])
  return (
    <Section
      title={t('reports.moisture')}
      aside={
        <SelectField size="sm" aria-label={t('runs.col.plot')} value={plotId} onChange={(e) => setPlotId(e.target.value)} options={plots.map((p) => [p.plotId, p.name])} className="w-44" />
      }
    >
      {readings.error ? <LoadError error={readings.error} onRetry={readings.reload} /> : <MoistureChart points={readings.data?.points} threshold={plot.data?.moistureThreshold} days={days} />}
    </Section>
  )
}

export function TankChart({ points, days, height = 220, emptyText }) {
  const { t, fmt } = useI18n()
  const ch = useChartTheme()
  if (!points.length) return <Empty className="py-6">{emptyText ?? t('reports.noTank')}</Empty>
  const data = points.map((p) => ({ t: new Date(p.t).getTime(), v: p.tankPercent, cm: p.tankLevelCm }))
  const tickFmt = (v) => (days > 7 ? fmt.date(v) : fmt.date(v, { weekday: 'short', hour: '2-digit', hourCycle: 'h23' }))
  return (
    <div style={{ height }} dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid {...ch.grid} />
          <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={tickFmt} {...ch.xAxis} />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => t('common.percent', { value: fmt.number(v) })} {...ch.yAxis} />
          <Tooltip
            {...ch.tooltip}
            labelFormatter={(v) => fmt.dateTime(v)}
            formatter={(v, _n, item) => [`${t('common.percent', { value: fmt.number(v, 1) })} · ${t('common.cm', { value: fmt.number(item.payload.cm, 1) })}`, t('reports.tankLevel')]}
          />
          <Line dataKey="v" stroke={ch.c.water} strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
