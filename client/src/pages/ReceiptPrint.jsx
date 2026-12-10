import { Link, useParams } from 'react-router-dom'
import { api } from '../api/client'
import { useLoad } from '../api/useLoad'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { canManageSubscriptions } from '../shell/access'
import { Button } from '../ui/Button'
import { LoadError, Loading } from '../ui/Page'
import { PrintHeader, PrintSection } from './ReportPrint'

// Printable receipt of an approved subscription payment, in simple MSA (or
// English). Saved as PDF from the browser, like the reports. The server only
// returns it to its Client, the Owner and Admins with the subscriptions permission.
export function ReceiptPrint() {
  const { id } = useParams()
  const { user } = useAuth()
  const { t, fmt } = useI18n()
  const { data, error, reload } = useLoad(() => api(`/receipts/${encodeURIComponent(id)}`), [id])
  const r = data?.receipt
  const money = (v) => `${fmt.number(Number(v), 2)} ${t('report.currency')}`
  const long = { day: 'numeric', month: 'long', year: 'numeric' }
  const ltr = (text) => (
    <span dir="ltr" className="inline-block">
      {text}
    </span>
  )

  const rows = r && [
    [t('report.receipt.client'), r.client.name],
    [t('report.receipt.email'), ltr(r.client.email)],
    [t('report.receipt.farm'), r.farmName ?? '—'],
    [t('report.receipt.period'), t('report.receipt.periodValue', { from: fmt.date(r.periodStart, long), to: fmt.date(r.periodEnd, long) })],
    [t('report.receipt.method'), t(`report.method.${r.method}`)],
    ...(r.reference ? [[t('report.receipt.reference'), ltr(r.reference)]] : []),
    [
      t('report.receipt.discount'),
      r.discount
        ? r.discount.percentOff
          ? t('payments.percentOff', { value: fmt.number(r.discount.percentOff) })
          : money(r.discount.amountOff)
        : t('report.receipt.noDiscount'),
    ],
    ...(r.discount?.reason ? [[t('report.receipt.discountReason'), r.discount.reason]] : []),
    [t(r.method === 'CASH' ? 'report.receipt.receivedBy' : 'report.receipt.approvedBy'), r.approvedBy],
  ]

  return (
    <div className="mx-auto max-w-[760px]">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link to={canManageSubscriptions(user) ? '/billing' : '/subscription'} className="text-sm font-semibold text-primary hover:underline">
          {t('report.back')}
        </Link>
        {r && <Button onClick={() => window.print()}>{t('report.printButton')}</Button>}
      </div>
      {error && !data ? (
        <LoadError error={error} onRetry={reload} />
      ) : !r ? (
        <Loading />
      ) : (
        <article>
          <PrintHeader
            title={t('report.receipt.title')}
            lines={[t('report.receipt.number', { number: r.number }), t('report.receipt.issued', { time: fmt.date(r.issuedAt, long) })]}
          />
          <PrintSection title={t('report.receipt.details')}>
            <table className="w-full border-collapse text-sm">
              <tbody>
                {rows.map(([label, value]) => (
                  <tr key={label} className="border-b border-line">
                    <th scope="row" className="w-48 bg-surface-2 px-3 py-2 text-start font-semibold">
                      {label}
                    </th>
                    <td className="num px-3 py-2">{value}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-line-strong">
                  <th scope="row" className="px-3 py-2.5 text-start text-md font-bold">
                    {t('report.receipt.amount')}
                  </th>
                  <td className="num px-3 py-2.5 text-lg font-bold">{money(r.amount)}</td>
                </tr>
              </tfoot>
            </table>
          </PrintSection>
          <footer className="mt-8 border-t border-line pt-2 text-xs text-muted">{t('report.receipt.footer')}</footer>
        </article>
      )}
    </div>
  )
}
