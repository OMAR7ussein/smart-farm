import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import { useLoad } from '../api/useLoad'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { Button } from '../ui/Button'
import { LoadError, Loading } from '../ui/Page'
import { incomeQuery } from '../api/reports'
import { IncomeChart } from './Billing'
import { PrintHeader, PrintSection, PrintTable } from './ReportPrint'

// Printable platform income report (Owner / permitted Admin), in simple MSA.
const DAY = /^\d{4}-\d{2}-\d{2}$/

export function IncomePrint() {
  const { user } = useAuth()
  const [issuedAt] = useState(() => new Date())
  const { t, fmt } = useI18n()
  const [params] = useSearchParams()
  const from = DAY.test(params.get('from') ?? '') ? params.get('from') : null
  const to = DAY.test(params.get('to') ?? '') ? params.get('to') : null
  const { data, error, reload } = useLoad(() => api(from && to ? incomeQuery(from, to) : '/billing/reports/income'), [from, to])
  const money = (v) => `${fmt.number(Number(v), 2)} ${t('report.currency')}`
  const long = { day: 'numeric', month: 'long', year: 'numeric' }

  return (
    <div className="mx-auto max-w-[900px]">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link to="/billing" className="text-sm font-semibold text-primary hover:underline">
          {t('report.back')}
        </Link>
        <Button onClick={() => window.print()}>{t('report.printButton')}</Button>
      </div>
      {error && !data ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <article>
          <PrintHeader
            title={t('report.incomeTitle')}
            lines={[
              t('report.range', { from: fmt.date(`${data.from}T12:00:00Z`, long), to: fmt.date(`${data.to}T12:00:00Z`, long) }),
              t('report.generated', { time: fmt.dateTime(issuedAt), name: user.name }),
            ]}
          />
          <PrintSection title={t('report.summary')}>
            <PrintTable
              head={[[t('report.item')], [t('report.value'), true]]}
              rows={[
                [t('report.incomeTotal'), money(data.totals.approvedAmount)],
                [t('report.approvedCount'), fmt.number(data.totals.approvedCount)],
                [t('report.rejectedCount'), fmt.number(data.totals.rejectedCount)],
                [t('report.pendingNow'), fmt.number(data.totals.pendingCount)],
                ...Object.entries(data.byMethod).map(([m, v]) => [`— ${t(`report.method.${m}`)}`, `${money(v.amount)} (${fmt.number(v.count)})`]),
              ]}
            />
          </PrintSection>
          <PrintSection title={t('report.byMonth')}>
            <IncomeChart byMonth={data.byMonth} height={200} emptyText={t('report.noPayments')} />
            <div className="mt-3">
              <PrintTable
                head={[[t('report.month')], [t('report.count'), true], [t('report.amount'), true]]}
                rows={data.byMonth.map((m) => [fmt.date(`${m.month}-15T12:00:00Z`, { month: 'long', year: 'numeric' }), fmt.number(m.count), money(m.amount)])}
                foot={[t('report.total'), fmt.number(data.totals.approvedCount), money(data.totals.approvedAmount)]}
              />
            </div>
          </PrintSection>
          <PrintSection title={t('report.clientsByState')}>
            <PrintTable head={[[t('report.state')], [t('report.count'), true]]} rows={Object.entries(data.clients).map(([s, n]) => [t(`report.states.${s}`), fmt.number(n)])} />
          </PrintSection>
          <section className="mb-6">
            <h2 className="mb-2 border-b border-line pb-1 text-md font-bold">{t('report.payments')}</h2>
            {data.payments.length === 0 ? (
              <p className="text-sm text-muted">{t('report.noPayments')}</p>
            ) : (
              <PrintTable
                head={[[t('report.approvedOn')], [t('report.client')], [t('report.farmCol')], [t('report.methodCol')], [t('report.reference')], [t('report.amount'), true]]}
                rows={data.payments.map((p) => [fmt.date(p.reviewedAt, { day: 'numeric', month: 'short', year: 'numeric' }), p.client, p.farm ?? '—', t(`report.method.${p.method}`), p.reference ?? '—', money(p.amount)])}
              />
            )}
          </section>
          <footer className="mt-8 border-t border-line pt-2 text-xs text-muted">{t('report.footer')}</footer>
        </article>
      )}
    </div>
  )
}
