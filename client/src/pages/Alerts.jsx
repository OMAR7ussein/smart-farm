import { useState } from 'react'
import { api } from '../api/client'
import { useLoad } from '../api/useLoad'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { Dot } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Notice } from '../ui/Notice'
import { Empty, LoadError, Loading, PageHeader, Section } from '../ui/Page'
import { Tabs } from '../ui/Tabs'
import { SEVERITY_TONE, alertText } from '../ui/alerts'
import { errorText } from '../ui/errors'

// Alerts of the farm: open ones first; dismissed ones stay for the record.
// Dismissing: staff and the Client; a Member for plots they control.
const PAGE = 50

export function Alerts() {
  const { user } = useAuth()
  const { farm, readOnly } = useFarm()
  const { t, fmt } = useI18n()
  const [status, setStatus] = useState('active')
  const [more, setMore] = useState({ busy: false, done: false })
  const [error, setError] = useState(null)

  const plots = useLoad(() => (farm ? api(`/farms/${farm.id}/plots`).then((d) => d.plots) : Promise.resolve([])), [farm?.id])
  const list = useLoad(async () => {
    setMore({ busy: false, done: false })
    if (!farm) return []
    const d = await api(`/farms/${farm.id}/alerts?status=${status}&limit=${PAGE}`)
    if (d.alerts.length < PAGE) setMore({ busy: false, done: true })
    return d.alerts
  }, [farm?.id, status], { live: { farmId: farm?.id, types: ['alert'] } })

  if (!farm) return <Empty>{t('farms.noFarm')}</Empty>

  const plotList = plots.data ?? []
  const plotName = Object.fromEntries(plotList.map((p) => [p.id, p.name]))
  const canDismiss = (a) =>
    !readOnly && (user.role !== 'MEMBER' || (a.plotId && plotList.find((p) => p.id === a.plotId)?.permissions.controlIrrigation))

  async function loadMore() {
    const last = list.data.at(-1)
    setMore({ busy: true, done: false })
    try {
      const d = await api(`/farms/${farm.id}/alerts?status=${status}&limit=${PAGE}&before=${encodeURIComponent(last.createdAt)}`)
      list.setData((l) => [...l, ...d.alerts])
      setMore({ busy: false, done: d.alerts.length < PAGE })
    } catch (err) {
      setError(err)
      setMore({ busy: false, done: false })
    }
  }

  async function dismiss(a) {
    setError(null)
    try {
      const d = await api(`/alerts/${a.id}/dismiss`, { method: 'POST' })
      list.setData((l) => (status === 'active' ? l.filter((x) => x.id !== a.id) : l.map((x) => (x.id === a.id ? d.alert : x))))
    } catch (err) {
      setError(err)
    }
  }

  return (
    <>
      <PageHeader title={t('alertsPage.title')} sub={farm.name} />
      <Tabs
        label={t('alertsPage.title')}
        value={status}
        onChange={setStatus}
        tabs={[
          ['active', t('alertsPage.active')],
          ['dismissed', t('alertsPage.dismissed')],
          ['all', t('alertsPage.all')],
        ]}
      />
      {error && <Notice tone="bad" className="mb-4">{errorText(t, error)}</Notice>}
      {list.error && !list.data ? (
        <LoadError error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty>{status === 'active' ? t('alertsPage.noneActive') : t('alertsPage.none')}</Empty>
      ) : (
        <Section flush>
          <ul>
            {list.data.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-2.5 last:border-b-0">
                <Dot tone={a.dismissedAt ? 'neutral' : SEVERITY_TONE[a.severity]} />
                <div className="min-w-0 flex-1">
                  <p className={a.dismissedAt ? 'text-ink-2' : 'font-semibold'}>{alertText(t, a, plotName)}</p>
                  <p className="num text-xs text-muted">
                    {t(`alertsPage.severity.${a.severity}`)} · {fmt.dateTime(a.createdAt)}
                    {a.dismissedAt && ` · ${t('alertsPage.dismissedAt', { time: fmt.dateTime(a.dismissedAt) })}`}
                  </p>
                </div>
                {!a.dismissedAt && canDismiss(a) && (
                  <Button size="sm" variant="secondary" onClick={() => dismiss(a)}>
                    {t('alertsPage.dismiss')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {list.data?.length > 0 && !more.done && (
        <div className="mt-4">
          <Button variant="secondary" onClick={loadMore} disabled={more.busy}>
            {t('common.loadMore')}
          </Button>
        </div>
      )}
    </>
  )
}
