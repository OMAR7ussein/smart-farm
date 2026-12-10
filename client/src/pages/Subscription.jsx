import { useEffect, useState } from 'react'
import { api, apiBlob } from '../api/client'
import { Link } from 'react-router-dom'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field, SelectField, TextArea } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { Empty, LoadError, Loading, PageHeader, Section } from '../ui/Page'
import { Table, THead, Td, Th, Tr } from '../ui/Table'
import { errorText } from '../ui/errors'
import { PAYMENT_TONE, STATE_TONE, discountText } from '../ui/payments'

// The Client's subscription: where it stands, our InstaPay / Vodafone Cash
// numbers, sending a payment (a transfer with its screenshot, or cash handed to
// the management, which waits until they confirm receipt), and past payments.
// Works even when the subscription has ended (that's how one renews).
const MAX_BYTES = 5 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function Subscription() {
  const { subscription: data, reloadSubscription } = useFarm()
  const { t } = useI18n()
  const [error, setError] = useState(null)

  useEffect(() => {
    reloadSubscription().catch(setError)
  }, [reloadSubscription])

  if (error && !data) return <LoadError error={error} onRetry={() => reloadSubscription()} />
  if (!data?.status) return <Loading />

  const pending = data.payments.find((p) => p.status === 'PENDING')
  return (
    <>
      <PageHeader title={t('subscriptionPage.title')} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-6">
          <StatusSection status={data.status} />
          <Section title={t('subscriptionPage.history')} flush>
            <PaymentsTable payments={data.payments} />
          </Section>
        </div>
        <div className="flex flex-col gap-6">
          <Section title={t('subscriptionPage.howToPay')}>
            <PaymentNumbers info={data.paymentInfo} />
            {data.discounts.length > 0 && (
              <Notice tone="ok" className="mt-3">
                {data.discounts.map((d) => (
                  <p key={d.id}>{discountText(t, d)}</p>
                ))}
              </Notice>
            )}
          </Section>
          <Section title={t('subscriptionPage.send')}>
            {pending ? <p className="text-sm text-ink-2">{t('subscriptionPage.pendingNote')}</p> : <PaymentForm onSent={reloadSubscription} />}
          </Section>
        </div>
      </div>
    </>
  )
}

function StatusSection({ status: s }) {
  const { t, fmt } = useI18n()
  const long = { day: 'numeric', month: 'long', year: 'numeric' }
  return (
    <Section title={t('subscriptionPage.status')} aside={<Badge tone={STATE_TONE[s.state]}>{t(`subscriptionPage.state.${s.state}`)}</Badge>}>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">{s.onTrial ? t('subscriptionPage.trialEnds') : t('subscriptionPage.ends')}</dt>
          <dd className="num text-md font-semibold">{fmt.date(s.endsAt, long)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('subscriptionPage.graceEnds')}</dt>
          <dd className="num text-md">{fmt.date(s.graceEndsAt, long)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-sm text-ink-2">{t(`subscriptionPage.explain.${s.readOnly ? 'READONLY' : s.state}`)}</p>
      <p className="mt-1 text-xs text-muted">{t('subscriptionPage.irrigationNote')}</p>
    </Section>
  )
}

function PaymentNumbers({ info }) {
  const { t } = useI18n()
  if (!info.instapay && !info.vodafoneCash) return <p className="text-sm text-muted">{t('subscriptionPage.noNumbers')}</p>
  return (
    <dl className="flex flex-col gap-3">
      {info.instapay && (
        <div>
          <dt className="text-xs text-muted">{t('payments.method.INSTAPAY')}</dt>
          <dd className="num text-md font-semibold" dir="ltr" style={{ textAlign: 'start' }}>
            {info.instapay}
          </dd>
        </div>
      )}
      {info.vodafoneCash && (
        <div>
          <dt className="text-xs text-muted">{t('payments.method.VODAFONE_CASH')}</dt>
          <dd className="num text-md font-semibold" dir="ltr" style={{ textAlign: 'start' }}>
            {info.vodafoneCash}
          </dd>
        </div>
      )}
      <p className="text-xs text-muted">{t('subscriptionPage.payNote')}</p>
    </dl>
  )
}

function PaymentForm({ onSent }) {
  const { t } = useI18n()
  const [form, setForm] = useState({ method: 'INSTAPAY', amount: '', reference: '', discountCode: '', note: '' })
  const [file, setFile] = useState(null)
  const [fileError, setFileError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const cash = form.method === 'CASH'

  function pick(e) {
    const f = e.target.files?.[0] ?? null
    setFileError(null)
    if (f && !TYPES.includes(f.type)) setFileError(t('errors.FILE_TYPE_NOT_ALLOWED'))
    else if (f && f.size > MAX_BYTES) setFileError(t('errors.FILE_TOO_LARGE'))
    setFile(f)
  }

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setState(null)
    const body = new FormData()
    body.set('method', form.method)
    body.set('amount', form.amount)
    if (!cash && form.reference.trim()) body.set('reference', form.reference.trim())
    if (form.discountCode.trim()) body.set('discountCode', form.discountCode.trim())
    if (form.note.trim()) body.set('note', form.note.trim())
    if (!cash) body.set('screenshot', file)
    try {
      await api('/subscription/payments', { method: 'POST', body })
      setState({ ok: true })
      await onSent()
    } catch (err) {
      setState({ error: err })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <SelectField
        label={t('payments.col.method')}
        value={form.method}
        onChange={set('method')}
        options={['INSTAPAY', 'VODAFONE_CASH', 'CASH'].map((m) => [m, t(`payments.method.${m}`)])}
      />
      {cash && <p className="text-xs text-muted">{t('subscriptionPage.cashNote')}</p>}
      <Field label={t('payments.amountEgp')} type="number" min={0.01} step={0.01} value={form.amount} onChange={set('amount')} required />
      {!cash && <Field label={t('payments.reference')} hint={t('common.optional')} value={form.reference} onChange={set('reference')} maxLength={100} dir="ltr" />}
      <Field label={t('payments.discountCode')} hint={t('common.optional')} value={form.discountCode} onChange={set('discountCode')} maxLength={32} dir="ltr" />
      {cash ? (
        <TextArea label={t('payments.noteLabel')} hint={t('common.optional')} value={form.note} onChange={set('note')} maxLength={500} rows={2} />
      ) : (
        <Field
          label={t('payments.screenshot')}
          hint={t('payments.screenshotHint')}
          error={fileError}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={pick}
          required
          className="[&_input]:py-1.5 [&_input]:h-auto"
        />
      )}
      {state?.error && <Notice tone="bad">{errorText(t, state.error)}</Notice>}
      {state?.ok && <Notice tone="ok">{t('subscriptionPage.sent')}</Notice>}
      <Button type="submit" disabled={busy || (!cash && (!file || Boolean(fileError))) || !form.amount}>
        {t('subscriptionPage.sendButton')}
      </Button>
    </form>
  )
}

export function PaymentsTable({ payments, showClient = false, actions }) {
  const { t, fmt } = useI18n()
  const [viewing, setViewing] = useState(null)
  if (!payments.length) return <Empty className="px-4 py-3">{t('payments.none')}</Empty>
  return (
    <>
      <Table minWidth={showClient ? 980 : 720}>
        <THead>
          <Th>{t('payments.col.date')}</Th>
          {showClient && <Th>{t('payments.col.client')}</Th>}
          <Th>{t('payments.col.method')}</Th>
          <Th end>{t('payments.col.amount')}</Th>
          <Th>{t('payments.col.status')}</Th>
          <Th>{t('payments.col.period')}</Th>
          <Th>{t('payments.col.receipt')}</Th>
          <Th end>
            <span className="sr-only">{t('common.actions')}</span>
          </Th>
        </THead>
        <tbody>
          {payments.map((p) => (
            <Tr key={p.id}>
              <Td className="num text-sm whitespace-nowrap text-ink-2">{fmt.dateTime(p.createdAt)}</Td>
              {showClient && (
                <Td>
                  <p className="font-semibold">{p.client?.name}</p>
                  <p className="text-xs text-muted">{p.client?.farm ?? p.client?.email}</p>
                </Td>
              )}
              <Td className="text-sm">
                {t(`payments.method.${p.method}`)}
                {p.reference && (
                  <span className="block text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>
                    {p.reference}
                  </span>
                )}
                {p.recorded && <span className="block text-xs text-muted">{t('payments.recorded')}</span>}
                {p.paidAt && <span className="num block text-xs text-muted">{t('payments.paidOn', { date: fmt.date(p.paidAt) })}</span>}
                {p.note && <span className="block w-48 text-xs text-ink-2">{p.note}</span>}
              </Td>
              <Td end className="num whitespace-nowrap">
                {t('payments.money', { value: fmt.number(Number(p.amount), 2) })}
                {p.discount && <span className="block text-xs text-muted">{p.discount.code ?? t('payments.discounted')}</span>}
              </Td>
              <Td>
                <Badge tone={PAYMENT_TONE[p.status]}>{t(p.method === 'CASH' && p.status === 'PENDING' ? 'payments.waitingCash' : `payments.status.${p.status}`)}</Badge>
                {p.rejectReason && <p className="mt-0.5 max-w-60 text-xs text-bad">{p.rejectReason}</p>}
              </Td>
              <Td className="num text-sm text-ink-2">{p.periodStart ? `${fmt.date(p.periodStart)} – ${fmt.date(p.periodEnd)}` : '—'}</Td>
              <Td className="text-sm whitespace-nowrap">
                {p.receipt ? (
                  <Link
                    to={`/receipts/${p.receipt.id}`}
                    dir="ltr"
                    className="font-semibold text-primary hover:underline"
                    aria-label={t('payments.openReceipt', { number: p.receipt.number })}
                  >
                    {p.receipt.number}
                  </Link>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </Td>
              <Td end>
                <div className="flex justify-end gap-1">
                  {p.hasScreenshot && (
                    <Button variant="quiet" size="sm" onClick={() => setViewing(p)}>
                      {t('payments.viewScreenshot')}
                    </Button>
                  )}
                  {actions?.(p)}
                </div>
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      {viewing && <ScreenshotDialog payment={viewing} onClose={() => setViewing(null)} />}
    </>
  )
}

/** The screenshot is private: fetched with the session, shown from a blob URL. */
function ScreenshotDialog({ payment, onClose }) {
  const { t } = useI18n()
  const [src, setSrc] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let url
    apiBlob(`/payments/${payment.id}/screenshot`)
      .then(({ blob }) => {
        url = URL.createObjectURL(blob)
        setSrc(url)
      })
      .catch(setError)
    return () => url && URL.revokeObjectURL(url)
  }, [payment.id])
  return (
    <Dialog open onClose={onClose} title={t('payments.screenshot')} width={720}>
      {error ? <Notice tone="bad">{errorText(t, error)}</Notice> : src ? <img src={src} alt={t('payments.screenshot')} className="mx-auto max-h-[60vh] rounded-sm" /> : <Loading />}
    </Dialog>
  )
}
