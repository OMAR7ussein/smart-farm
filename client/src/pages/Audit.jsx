import { useState } from 'react'
import { api } from '../api/client'
import { useLoad } from '../api/useLoad'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { isStaff } from '../shell/access'
import { Button } from '../ui/Button'
import { SelectField } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { Empty, LoadError, Loading, PageHeader, Section } from '../ui/Page'
import { Table, THead, Td, Th, Tr } from '../ui/Table'
import { errorText } from '../ui/errors'

// Who did what and when: irrigation commands, schedule changes, accounts and
// permissions, payments. Staff see everything (or one farm); a Client sees
// their own farm. Read-only.
const PAGE = 50

export function Audit() {
  const { user } = useAuth()
  const { farms, farm } = useFarm()
  const { t, fmt } = useI18n()
  const staff = isStaff(user)
  const [scope, setScope] = useState(staff ? 'all' : 'farm')
  const [next, setNext] = useState(null)
  const [moreError, setMoreError] = useState(null)
  const farmId = staff ? (scope === 'all' ? null : scope) : null
  const query = (before) => {
    const q = new URLSearchParams({ limit: PAGE })
    if (farmId) q.set('farmId', farmId)
    if (before) q.set('before', before)
    return `/audit?${q}`
  }
  const list = useLoad(async () => {
    const d = await api(query())
    setNext(d.nextBefore)
    return d.entries
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmId])
  const farmName = Object.fromEntries(farms.map((f) => [f.id, f.name]))

  async function loadMore() {
    setMoreError(null)
    try {
      const d = await api(query(next))
      list.setData((l) => [...l, ...d.entries])
      setNext(d.nextBefore)
    } catch (err) {
      setMoreError(err)
    }
  }

  return (
    <>
      <PageHeader
        title={t('audit.title')}
        sub={staff ? null : farm?.name}
        actions={
          staff && (
            <SelectField size="sm" aria-label={t('users.col.farm')} value={scope} onChange={(e) => setScope(e.target.value)} className="w-60">
              <option value="all">{t('audit.allFarms')}</option>
              {farms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </SelectField>
          )
        }
      />
      {list.error && !list.data ? (
        <LoadError error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty>{t('audit.none')}</Empty>
      ) : (
        <Section flush>
          <Table minWidth={staff ? 900 : 720}>
            <THead>
              <Th>{t('audit.col.time')}</Th>
              <Th>{t('audit.col.who')}</Th>
              <Th>{t('audit.col.what')}</Th>
              <Th>{t('audit.col.details')}</Th>
              {staff && scope === 'all' && <Th>{t('users.col.farm')}</Th>}
              {staff && <Th>{t('audit.col.ip')}</Th>}
            </THead>
            <tbody>
              {list.data.map((e) => (
                <Tr key={e.id}>
                  <Td className="num text-sm whitespace-nowrap text-ink-2">{fmt.dateTime(e.createdAt)}</Td>
                  <Td className="text-sm" dir="ltr" style={{ textAlign: 'start' }}>
                    {e.actorEmail ?? t('audit.system')}
                  </Td>
                  <Td className="font-semibold">{actionText(t, e.action)}</Td>
                  <Td className="num max-w-[320px] truncate text-sm text-ink-2" title={JSON.stringify(e.details ?? {})}>
                    {summary(t, fmt, e.details)}
                  </Td>
                  {staff && scope === 'all' && <Td className="text-sm text-ink-2">{farmName[e.farmId] ?? '—'}</Td>}
                  {staff && (
                    <Td className="font-mono text-xs text-muted" dir="ltr">
                      {e.ip ?? '—'}
                    </Td>
                  )}
                </Tr>
              ))}
            </tbody>
          </Table>
        </Section>
      )}
      {moreError && <Notice tone="bad" className="mt-4">{errorText(t, moreError)}</Notice>}
      {next && (
        <div className="mt-4">
          <Button variant="secondary" onClick={loadMore}>
            {t('common.loadMore')}
          </Button>
        </div>
      )}
    </>
  )
}

function actionText(t, action) {
  const key = `audit.actions.${action.replaceAll('.', '_')}`
  return t(key) === key ? action : t(key)
}

/** A few readable facts from the details (the full JSON is in the tooltip). */
function summary(t, fmt, d) {
  if (!d) return ''
  const parts = []
  if (d.email ?? d.clientEmail) parts.push(d.email ?? d.clientEmail)
  if (d.name) parts.push(d.name)
  if (d.plot !== undefined) parts.push(t('audit.plotNo', { n: fmt.number(d.plot) }))
  if (d.liters !== undefined) parts.push(t('common.liters', { value: fmt.number(d.liters, 1) }))
  if (d.duration_s !== undefined) parts.push(fmt.duration(d.duration_s))
  if (d.startTime) parts.push(fmt.clock(d.startTime))
  if (d.amount) parts.push(d.amount)
  if (d.reason) parts.push(d.reason)
  if (d.deviceId) parts.push(d.deviceId)
  if (d.changes) parts.push(Object.keys(d.changes).map((k) => t(`audit.fields.${k}`) === `audit.fields.${k}` ? k : t(`audit.fields.${k}`)).join('، '))
  return parts.join(' · ')
}
