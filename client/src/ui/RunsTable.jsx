import { Fragment, useState } from 'react'
import { useI18n } from '../i18n/I18nProvider'
import { Badge } from './Badge'
import { Empty } from './Page'
import { Table, THead, Td, Th, Tr } from './Table'

const STATUS_TONE = { RUNNING: 'water', DONE: 'ok', STOPPED_EARLY: 'warn', FAILED: 'bad', SKIPPED: 'neutral' }

export function RunStatus({ run }) {
  const { t } = useI18n()
  return <Badge tone={STATUS_TONE[run.status]}>{t(`runs.status.${run.status}`)}</Badge>
}

/**
 * Irrigation history rows. `runs` holds history entries: ordinary runs
 * (kind "run") and automatic cycles (kind "cycle"), each cycle one row with
 * its pulses under it on demand. `plotName`: { [plotId]: name }; omit the
 * plot column with showPlot=false.
 */
export function RunsTable({ runs, plotName = {}, showPlot = true, empty }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(() => new Set())
  if (!runs.length) return <Empty className="px-4 py-3">{empty ?? t('runs.none')}</Empty>
  const toggle = (id) =>
    setOpen((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  return (
    <Table minWidth={showPlot ? 760 : 520}>
      <THead>
        <Th>{t('runs.col.start')}</Th>
        {showPlot && <Th>{t('runs.col.plot')}</Th>}
        <Th>{t('runs.col.source')}</Th>
        <Th>{t('runs.col.result')}</Th>
        <Th end>{t('runs.col.liters')}</Th>
        <Th end>{t('runs.col.duration')}</Th>
      </THead>
      <tbody>
        {runs.map((r) =>
          r.kind === 'cycle' ? (
            <Fragment key={r.id}>
              <CycleRow cycle={r} plotName={plotName} showPlot={showPlot} open={open.has(r.id)} onToggle={() => toggle(r.id)} />
              {open.has(r.id) && r.runs?.map((p) => <PulseRow key={p.id} pulse={p} showPlot={showPlot} />)}
            </Fragment>
          ) : (
            <RunRow key={r.id} run={r} plotName={plotName} showPlot={showPlot} />
          ),
        )}
      </tbody>
    </Table>
  )
}

function reasonText(t, r) {
  if (!r.reason) return null
  const key = `runs.reason.${r.reason}`
  return t(key) === key ? r.reason : t(key)
}

function Result({ run }) {
  const { t } = useI18n()
  const reason = reasonText(t, run)
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <RunStatus run={run} />
      {reason && <span className="text-xs text-muted">{reason}</span>}
    </div>
  )
}

function Liters({ delivered, target }) {
  const { t, fmt } = useI18n()
  return (
    <>
      {fmt.number(delivered, 1)}
      {target !== null && target !== undefined && <span className="text-muted"> / {fmt.number(target, 1)}</span>}
      <span className="text-xs text-muted"> {t('common.litersUnit')}</span>
    </>
  )
}

function RunRow({ run: r, plotName, showPlot }) {
  const { t, fmt } = useI18n()
  return (
    <Tr>
      <Td className="num text-sm whitespace-nowrap text-ink-2">{fmt.dateTime(r.startedAt)}</Td>
      {showPlot && <Td>{plotName[r.plotId] ?? '—'}</Td>}
      <Td className="text-ink-2">{t(`runs.source.${r.source}`)}</Td>
      <Td>
        <Result run={r} />
      </Td>
      <Td end className="num whitespace-nowrap">
        <Liters delivered={r.deliveredLiters} target={r.targetLiters} />
      </Td>
      <Td end className="num text-sm whitespace-nowrap text-ink-2">{fmt.duration(r.durationS)}</Td>
    </Tr>
  )
}

/** One automatic cycle: total water, pulses, moisture before → after. */
function CycleRow({ cycle: c, plotName, showPlot, open, onToggle }) {
  const { t, fmt } = useI18n()
  const pct = (v) => (v === null || v === undefined ? '—' : fmt.number(v))
  return (
    <Tr className={open ? 'border-b-0' : ''}>
      <Td className="num text-sm whitespace-nowrap text-ink-2">{fmt.dateTime(c.startedAt ?? c.createdAt)}</Td>
      {showPlot && <Td>{plotName[c.plotId] ?? '—'}</Td>}
      <Td className="text-ink-2">
        {t('runs.source.AUTOMATIC')}
        {c.manual && <span className="text-xs text-muted"> · {t('runs.cycle.byButton')}</span>}
      </Td>
      <Td>
        <Result run={c} />
        <p className="num mt-0.5 text-xs text-muted">
          {c.moistureEnd === null
            ? t('runs.cycle.moistureFrom', { from: pct(c.moistureStart) })
            : t('runs.cycle.moisture', { from: pct(c.moistureStart), to: pct(c.moistureEnd) })}
          {c.targetPct !== null && <> · {t('runs.cycle.target', { value: pct(c.targetPct) })}</>}
        </p>
      </Td>
      <Td end className="num whitespace-nowrap">
        <Liters delivered={c.deliveredLiters} />
        <p className="mt-0.5 text-xs">
          {c.runs?.length > 0 ? (
            <button type="button" onClick={onToggle} aria-expanded={open} className="text-primary underline-offset-2 hover:underline">
              {t('runs.cycle.pulses', { n: fmt.number(c.pulses) })} · {t(open ? 'runs.cycle.hidePulses' : 'runs.cycle.showPulses')}
            </button>
          ) : (
            <span className="text-muted">{t('runs.cycle.pulses', { n: fmt.number(c.pulses) })}</span>
          )}
        </p>
      </Td>
      <Td end className="num text-sm whitespace-nowrap text-ink-2">{fmt.duration(c.durationS)}</Td>
    </Tr>
  )
}

function PulseRow({ pulse: p, showPlot }) {
  const { t, fmt } = useI18n()
  return (
    <Tr className="bg-surface-2/60 text-sm">
      <Td className="num whitespace-nowrap text-muted">{fmt.dateTime(p.startedAt)}</Td>
      {showPlot && <Td />}
      <Td className="ps-8 text-ink-2">{t('runs.cycle.pulse', { n: fmt.number(p.pulse ?? 0) })}</Td>
      <Td>
        <Result run={p} />
      </Td>
      <Td end className="num whitespace-nowrap">
        <Liters delivered={p.deliveredLiters} target={p.targetLiters} />
      </Td>
      <Td end className="num whitespace-nowrap text-muted">{fmt.duration(p.durationS)}</Td>
    </Tr>
  )
}
