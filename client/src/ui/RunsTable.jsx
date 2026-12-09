import { useI18n } from '../i18n/I18nProvider'
import { Badge } from './Badge'
import { Empty } from './Page'
import { Table, THead, Td, Th, Tr } from './Table'

const STATUS_TONE = { RUNNING: 'water', DONE: 'ok', STOPPED_EARLY: 'warn', FAILED: 'bad', SKIPPED: 'neutral' }

export function RunStatus({ run }) {
  const { t } = useI18n()
  return <Badge tone={STATUS_TONE[run.status]}>{t(`runs.status.${run.status}`)}</Badge>
}

/** Irrigation history rows. `plotName`: { [plotId]: name }; omit the plot column with showPlot=false. */
export function RunsTable({ runs, plotName = {}, showPlot = true, empty }) {
  const { t, fmt } = useI18n()
  if (!runs.length) return <Empty className="px-4 py-3">{empty ?? t('runs.none')}</Empty>
  const reason = (r) => {
    if (!r.reason) return null
    const key = `runs.reason.${r.reason}`
    return t(key) === key ? r.reason : t(key)
  }
  return (
    <Table minWidth={showPlot ? 720 : 480}>
      <THead>
        <Th>{t('runs.col.start')}</Th>
        {showPlot && <Th>{t('runs.col.plot')}</Th>}
        <Th>{t('runs.col.source')}</Th>
        <Th>{t('runs.col.result')}</Th>
        <Th end>{t('runs.col.liters')}</Th>
        <Th end>{t('runs.col.duration')}</Th>
      </THead>
      <tbody>
        {runs.map((r) => (
          <Tr key={r.id}>
            <Td className="num text-sm whitespace-nowrap text-ink-2">{fmt.dateTime(r.startedAt)}</Td>
            {showPlot && <Td>{plotName[r.plotId] ?? '—'}</Td>}
            <Td className="text-ink-2">{t(`runs.source.${r.source}`)}</Td>
            <Td>
              <div className="flex flex-wrap items-center gap-x-2">
                <RunStatus run={r} />
                {reason(r) && <span className="text-xs text-muted">{reason(r)}</span>}
              </div>
            </Td>
            <Td end className="num whitespace-nowrap">
              {fmt.number(r.deliveredLiters, 1)}
              {r.targetLiters !== null && <span className="text-muted"> / {fmt.number(r.targetLiters, 1)}</span>}
              <span className="text-xs text-muted"> {t('common.litersUnit')}</span>
            </Td>
            <Td end className="num text-sm whitespace-nowrap text-ink-2">{fmt.duration(r.durationS)}</Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  )
}
