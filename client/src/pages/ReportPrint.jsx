import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLoad } from '../api/useLoad'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { Button } from '../ui/Button'
import { LogoMark } from '../ui/Logo'
import { Empty, LoadError, Loading } from '../ui/Page'
import { loadReport } from '../api/reports'
import { DailyWaterChart, TankChart } from './Reports'

// Printable farm report ("Save as PDF / Print" in the browser). Wording is
// simple Modern Standard Arabic (`report.*` keys) so the document reads as
// official. Navigation and buttons are hidden on paper; sections avoid
// breaking across pages.
export function ReportPrint() {
  const { farm } = useFarm()
  const { t } = useI18n()
  const [params] = useSearchParams()
  const days = [7, 14, 30].includes(Number(params.get('days'))) ? Number(params.get('days')) : 7
  const { data, error, reload } = useLoad(() => (farm ? loadReport(farm.id, days) : Promise.resolve(null)), [farm?.id, days])

  if (!farm) return <Empty>{t('farms.noFarm')}</Empty>
  return (
    <div className="mx-auto max-w-[900px]">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link to="/reports" className="text-sm font-semibold text-primary hover:underline">
          {t('report.back')}
        </Link>
        <Button onClick={() => window.print()}>{t('report.printButton')}</Button>
      </div>
      {error && !data ? <LoadError error={error} onRetry={reload} /> : !data ? <Loading /> : <PrintBody farm={farm} data={data} days={days} />}
    </div>
  )
}

export function PrintHeader({ title, lines }) {
  const { t } = useI18n()
  return (
    <header className="mb-6 flex items-start justify-between gap-6 border-b-2 border-ink pb-4">
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        {lines.map((l) => (
          <p key={l} className="num text-sm text-ink-2">
            {l}
          </p>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <LogoMark size={30} />
        <span className="text-lg font-bold">{t('app.name')}</span>
      </div>
    </header>
  )
}

export function PrintSection({ title, children }) {
  return (
    <section className="mb-6 break-inside-avoid">
      <h2 className="mb-2 border-b border-line pb-1 text-md font-bold">{title}</h2>
      {children}
    </section>
  )
}

export function PrintTable({ head, rows, foot }) {
  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className="border-b border-line-strong bg-surface-2">
          {head.map(([text, end], i) => (
            <th key={i} className={`px-2 py-1 font-semibold ${end ? 'text-end' : 'text-start'}`}>
              {text}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-line break-inside-avoid">
            {r.map((cell, j) => (
              <td key={j} className={`num px-2 py-1 ${head[j][1] ? 'text-end' : ''}`}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {foot && (
        <tfoot>
          <tr className="border-t-2 border-line-strong font-bold">
            {foot.map((cell, j) => (
              <td key={j} className={`num px-2 py-1 ${head[j][1] ? 'text-end' : ''}`}>
                {cell}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  )
}

function PrintBody({ farm, data, days }) {
  const { user } = useAuth()
  const [issuedAt] = useState(() => new Date())
  const { t, fmt } = useI18n()
  const { summary, runs, tank } = data
  const plotName = Object.fromEntries(summary.byPlot.map((p) => [p.plotId, p.name]))
  const r = summary.runsByStatus
  const runCount = Object.values(r).reduce((a, b) => a + b, 0)
  const L = (v) => fmt.number(v, 1)
  const long = { day: 'numeric', month: 'long', year: 'numeric' }
  const reason = (x) => {
    if (!x.reason) return ''
    const key = `report.reason.${x.reason}`
    return t(key) === key ? x.reason : t(key)
  }

  return (
    <article className="text-ink">
      <PrintHeader
        title={t('report.title')}
        lines={[
          t('report.farm', { name: farm.name }),
          t('report.period', { days: fmt.number(days), from: fmt.date(summary.from, long), to: fmt.date(summary.to, long) }),
          t('report.generated', { time: fmt.dateTime(issuedAt), name: user.name }),
        ]}
      />

      <PrintSection title={t('report.summary')}>
        <PrintTable
          head={[[t('report.item')], [t('report.value'), true]]}
          rows={[
            [t('report.totalWater'), `${L(summary.totalLiters)} ${t('report.litersUnit')}`],
            [t('report.avgPerDay'), `${L(summary.totalLiters / days)} ${t('report.litersUnit')}`],
            [t('report.runCount'), fmt.number(runCount)],
            ...['DONE', 'STOPPED_EARLY', 'FAILED', 'SKIPPED'].map((s) => [`— ${t(`report.status.${s}`)}`, fmt.number(r[s] ?? 0)]),
            [t('report.alertCount'), fmt.number(Object.values(summary.alertsByType).reduce((a, b) => a + b, 0))],
          ]}
        />
      </PrintSection>

      <PrintSection title={t('report.waterPerDay')}>
        <DailyWaterChart daily={summary.daily} height={200} />
        <div className="mt-3">
          <PrintTable
            head={[[t('report.date')], [t('report.water'), true]]}
            rows={summary.daily.map((d) => [fmt.date(`${d.date}T12:00:00Z`, { weekday: 'long', day: 'numeric', month: 'long' }), L(d.liters)])}
            foot={[t('report.total'), L(summary.totalLiters)]}
          />
        </div>
      </PrintSection>

      <PrintSection title={t('report.byPlot')}>
        <PrintTable
          head={[[t('report.plot')], [t('report.water'), true], [t('report.share'), true]]}
          rows={summary.byPlot.map((p) => [p.name, L(p.liters), summary.totalLiters ? `${fmt.number((p.liters / summary.totalLiters) * 100)}٪` : '—'])}
          foot={[t('report.total'), L(summary.totalLiters), '']}
        />
      </PrintSection>

      {Object.keys(summary.alertsByType).length > 0 && (
        <PrintSection title={t('report.alerts')}>
          <PrintTable
            head={[[t('report.alertType')], [t('report.count'), true]]}
            rows={Object.entries(summary.alertsByType).map(([type, n]) => [t(`report.alertTypes.${type}`), fmt.number(n)])}
          />
        </PrintSection>
      )}

      <PrintSection title={t('report.tank')}>
        <TankChart points={tank.points} days={days} height={180} emptyText={t('report.noTank')} />
      </PrintSection>

      <section className="mb-6">
        <h2 className="mb-2 border-b border-line pb-1 text-md font-bold">{t('report.history')}</h2>
        {runs.length === 0 ? (
          <p className="text-sm text-muted">{t('report.noRuns')}</p>
        ) : (
          <PrintTable
            head={[[t('report.start')], [t('report.plot')], [t('report.source')], [t('report.result')], [t('report.delivered'), true], [t('report.duration'), true]]}
            rows={[...runs].reverse().map((x) => [
              fmt.dateTime(x.startedAt),
              plotName[x.plotId] ?? '—',
              x.kind === 'cycle'
                ? `${t('report.sourceNames.AUTOMATIC')} — ${t('report.cyclePulses', { n: fmt.number(x.pulses) })}`
                : t(`report.sourceNames.${x.source}`),
              [t(`report.status.${x.status}`), reason(x)].filter(Boolean).join(' — '),
              L(x.deliveredLiters),
              fmt.duration(x.durationS),
            ])}
          />
        )}
        {runs.length >= 200 && <p className="mt-2 text-xs text-muted">{t('report.historyCut')}</p>}
      </section>

      <footer className="mt-8 border-t border-line pt-2 text-xs text-muted">{t('report.footer')}</footer>
    </article>
  )
}
