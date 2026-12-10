import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api/client'
import { download, useLoad } from '../api/useLoad'
import { incomeQuery } from '../api/reports'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { useChartTheme } from '../ui/chart'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { Field, SelectField, Segmented, TextArea } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { Empty, LoadError, Loading, PageHeader, Section } from '../ui/Page'
import { Table, THead, Td, Th, Tr } from '../ui/Table'
import { Tabs } from '../ui/Tabs'
import { errorText } from '../ui/errors'
import { Figures } from './Reports'
import { PaymentsTable } from './Subscription'
import { STATE_TONE, discountText } from '../ui/payments'

// Platform subscriptions: the Owner, and Admins the Owner allowed. Review
// payments (a rejection needs a reason the Client sees; a Client's cash payment
// is approved by confirming the money arrived), record cash received directly,
// free periods,
// discounts (an Admin's wait for the Owner), payment numbers and periods
// (the Owner changes them), and income.
export function Billing() {
  const { t } = useI18n()
  const [tab, setTab] = useState('payments')
  const pendingCount = useLoad(() => api('/billing/payments?status=PENDING&limit=200').then((d) => d.payments.length), [tab])
  return (
    <>
      <PageHeader title={t('billing.title')} />
      <Tabs
        label={t('billing.title')}
        value={tab}
        onChange={setTab}
        tabs={[
          ['payments', t('billing.tabs.payments'), pendingCount.data],
          ['subscriptions', t('billing.tabs.subscriptions')],
          ['discounts', t('billing.tabs.discounts')],
          ['income', t('billing.tabs.income')],
          ['settings', t('billing.tabs.settings')],
        ]}
      />
      {tab === 'payments' && <Payments onReviewed={pendingCount.reload} />}
      {tab === 'subscriptions' && <Subscriptions />}
      {tab === 'discounts' && <Discounts />}
      {tab === 'income' && <Income />}
      {tab === 'settings' && <BillingSettings />}
    </>
  )
}

function Payments({ onReviewed }) {
  const { t, fmt } = useI18n()
  const [status, setStatus] = useState('PENDING')
  const { data, error, reload } = useLoad(() => api(`/billing/payments?status=${status}&limit=100`).then((d) => d.payments), [status])
  const [approving, setApproving] = useState(null)
  const [rejecting, setRejecting] = useState(null)
  const done = () => {
    reload()
    onReviewed()
  }

  return (
    <>
      <div className="mb-4">
        <Segmented
          label={t('payments.col.status')}
          value={status}
          onChange={setStatus}
          options={[...['PENDING', 'APPROVED', 'REJECTED'].map((s) => [s, t(`payments.status.${s}`)]), ['all', t('billing.all')]]}
        />
      </div>
      {error && !data ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <Section flush>
          <PaymentsTable
            payments={data}
            showClient
            actions={(p) =>
              p.status === 'PENDING' && (
                <>
                  <Button size="sm" variant="secondary" onClick={() => setApproving(p)}>
                    {t(p.method === 'CASH' ? 'billing.confirmCash' : 'billing.approve')}
                  </Button>
                  <Button size="sm" variant="quiet" onClick={() => setRejecting(p)} className="text-bad hover:text-bad">
                    {t('billing.reject')}
                  </Button>
                </>
              )
            }
          />
        </Section>
      )}
      <ConfirmDialog
        open={Boolean(approving)}
        onClose={() => setApproving(null)}
        title={t(approving?.method === 'CASH' ? 'billing.confirmCashTitle' : 'billing.approveTitle')}
        body={approving && t(approving.method === 'CASH' ? 'billing.confirmCashBody' : 'billing.approveBody', { name: approving.client?.name, amount: fmt.number(Number(approving.amount), 2) })}
        confirmLabel={t(approving?.method === 'CASH' ? 'billing.confirmCash' : 'billing.approve')}
        onConfirm={async () => {
          await api(`/billing/payments/${approving.id}/approve`, { method: 'POST' })
          done()
        }}
      />
      {rejecting && <RejectDialog payment={rejecting} onClose={() => setRejecting(null)} onDone={done} />}
    </>
  )
}

function RejectDialog({ payment, onClose, onDone }) {
  const { t } = useI18n()
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api(`/billing/payments/${payment.id}/reject`, { method: 'POST', body: { reason: reason.trim() } })
      onDone()
      onClose()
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
      title={t('billing.rejectTitle', { name: payment.client?.name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="reject-form" variant="danger" disabled={busy || reason.trim().length < 3}>
            {t('billing.reject')}
          </Button>
        </>
      }
    >
      <form id="reject-form" onSubmit={submit} className="flex flex-col gap-3">
        <TextArea label={t('billing.reason')} hint={t('billing.reasonHint')} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} />
        {error && <Notice tone="bad">{errorText(t, error)}</Notice>}
      </form>
    </Dialog>
  )
}

function Subscriptions() {
  const { t, fmt } = useI18n()
  const { data, error, reload } = useLoad(() => api('/billing/subscriptions').then((d) => d.subscriptions), [])
  const [editing, setEditing] = useState(null)
  const [recording, setRecording] = useState(null)
  const [recorded, setRecorded] = useState(null)
  if (error && !data) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Loading />
  if (!data.length) return <Empty>{t('billing.noClients')}</Empty>
  return (
    <Section flush>
      {recorded && (
        <Notice tone="ok" className="m-3">
          {t('billing.cashRecorded', { date: fmt.date(recorded, { day: 'numeric', month: 'long', year: 'numeric' }) })}
        </Notice>
      )}
      <Table minWidth={900}>
        <THead>
          <Th>{t('payments.col.client')}</Th>
          <Th>{t('payments.col.status')}</Th>
          <Th>{t('billing.endsAt')}</Th>
          <Th>{t('billing.freeUntil')}</Th>
          <Th>{t('billing.paidUntil')}</Th>
          <Th end>
            <span className="sr-only">{t('common.actions')}</span>
          </Th>
        </THead>
        <tbody>
          {data.map((s) => (
            <Tr key={s.client.id}>
              <Td>
                <p className="font-semibold">
                  {s.client.name}
                  {!s.client.active && <Badge tone="bad" className="ms-2">{t('users.state.disabled')}</Badge>}
                </p>
                <p className="text-xs text-muted">{s.client.farm?.name ?? s.client.email}</p>
              </Td>
              <Td>
                <Badge tone={STATE_TONE[s.status.state]}>{t(`subscriptionPage.state.${s.status.state}`)}</Badge>
                {s.status.readOnly && <span className="ms-2 text-xs text-bad">{t('billing.readOnly')}</span>}
                {s.status.reviewHoldUntil && <span className="ms-2 text-xs text-warn">{t('billing.onHold')}</span>}
              </Td>
              <Td className="num text-sm">{fmt.date(s.status.endsAt, { day: 'numeric', month: 'short', year: 'numeric' })}</Td>
              <Td className="num text-sm text-ink-2">{fmt.date(s.freeUntil, { day: 'numeric', month: 'short', year: 'numeric' })}</Td>
              <Td className="num text-sm text-ink-2">{s.paidUntil ? fmt.date(s.paidUntil, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</Td>
              <Td end>
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="quiet" onClick={() => setRecording(s)}>
                    {t('billing.recordCash')}
                  </Button>
                  <Button size="sm" variant="quiet" onClick={() => setEditing(s)}>
                    {t('billing.setFree')}
                  </Button>
                </div>
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      {editing && <FreeUntilDialog sub={editing} onClose={() => setEditing(null)} onDone={reload} />}
      {recording && (
        <CashDialog
          sub={recording}
          onClose={() => setRecording(null)}
          onDone={(endsAt) => {
            setRecorded(endsAt)
            reload()
          }}
        />
      )}
    </Section>
  )
}

const cairoDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d)

/** YYYY-MM-DD plus whole months, clamped to the month's last day (Jan 31 → Feb 28). */
function addMonth(day) {
  const [y, m, d] = day.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10)
}

/** Cash handed to the Owner / an Admin: recorded and approved in one go, receipt in their name. */
function CashDialog({ sub, onClose, onDone }) {
  const { t } = useI18n()
  const [today] = useState(() => cairoDay(new Date()))
  const [form, setForm] = useState(() => {
    // A new period starts where the current one ends, or today if it already ended.
    const ends = cairoDay(new Date(sub.status.endsAt))
    const from = ends > today ? ends : today
    return { amount: '', paidAt: today, periodStart: from, periodEnd: addMonth(from), note: '' }
  })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await api('/billing/payments/cash', {
        method: 'POST',
        body: {
          clientId: sub.client.id,
          amount: Number(form.amount),
          paidAt: form.paidAt,
          periodStart: form.periodStart,
          periodEnd: form.periodEnd,
          ...(form.note.trim() && { note: form.note.trim() }),
        },
      })
      onDone(res.subscriptionEndsAt)
      onClose()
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
      title={t('billing.recordCashTitle', { name: sub.client.name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="cash-form" disabled={busy || !form.amount || !form.paidAt || !form.periodStart || !form.periodEnd}>
            {t('billing.recordCash')}
          </Button>
        </>
      }
    >
      <form id="cash-form" onSubmit={submit} className="grid grid-cols-2 gap-4">
        <p className="col-span-2 text-sm text-ink-2">{t('billing.recordCashHint')}</p>
        <Field label={t('payments.amountEgp')} type="number" min={0.01} step={0.01} value={form.amount} onChange={set('amount')} required />
        <Field label={t('billing.paidAt')} type="date" max={today} value={form.paidAt} onChange={set('paidAt')} required />
        <Field label={t('billing.periodFrom')} type="date" value={form.periodStart} onChange={set('periodStart')} required />
        <Field label={t('billing.periodTo')} type="date" min={form.periodStart} value={form.periodEnd} onChange={set('periodEnd')} required />
        <TextArea label={t('payments.noteLabel')} hint={t('common.optional')} value={form.note} onChange={set('note')} maxLength={500} rows={2} className="col-span-2" />
        {error && (
          <Notice tone="bad" className="col-span-2">
            {errorText(t, error)}
          </Notice>
        )}
      </form>
    </Dialog>
  )
}

function FreeUntilDialog({ sub, onClose, onDone }) {
  const { t } = useI18n()
  const [date, setDate] = useState(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(sub.freeUntil)))
  const [note, setNote] = useState('')
  const [error, setError] = useState(null)
  async function submit(e) {
    e.preventDefault()
    setError(null)
    try {
      // End of the chosen day in Cairo (UTC+2/+3): 21:59 UTC is safely inside it.
      await api(`/billing/subscriptions/${sub.client.id}/free-until`, { method: 'PUT', body: { freeUntil: `${date}T21:59:00.000Z`, ...(note.trim() && { note: note.trim() }) } })
      onDone()
      onClose()
    } catch (err) {
      setError(err)
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('billing.freeTitle', { name: sub.client.name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="free-form" disabled={!date}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="free-form" onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t('billing.freeUntil')} hint={t('billing.freeHint')} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        <TextArea label={t('billing.note')} hint={t('common.optional')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} />
        {error && <Notice tone="bad">{errorText(t, error)}</Notice>}
      </form>
    </Dialog>
  )
}

const DISCOUNT_TONE = { PENDING_APPROVAL: 'warn', ACTIVE: 'ok', REJECTED: 'bad', DISABLED: 'neutral' }

function Discounts() {
  const { user } = useAuth()
  const { t, fmt } = useI18n()
  const discounts = useLoad(() => api('/billing/discounts').then((d) => d.discounts), [])
  const clients = useLoad(() => api('/billing/subscriptions').then((d) => d.subscriptions.map((s) => s.client)), [])
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState(null)
  const clientName = Object.fromEntries((clients.data ?? []).map((c) => [c.id, c.name]))

  async function act(d, action) {
    setError(null)
    try {
      await api(`/billing/discounts/${d.id}/${action}`, { method: 'POST' })
      discounts.reload()
    } catch (err) {
      setError(err)
    }
  }

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-ink-2">{user.role === 'OWNER' ? t('billing.discountNoteOwner') : t('billing.discountNoteAdmin')}</p>
        <Button onClick={() => setCreating(true)}>{t('billing.addDiscount')}</Button>
      </div>
      {error && <Notice tone="bad" className="mb-4">{errorText(t, error)}</Notice>}
      {discounts.error && !discounts.data ? (
        <LoadError error={discounts.error} onRetry={discounts.reload} />
      ) : !discounts.data ? (
        <Loading />
      ) : discounts.data.length === 0 ? (
        <Empty>{t('billing.noDiscounts')}</Empty>
      ) : (
        <Section flush>
          <Table minWidth={900}>
            <THead>
              <Th>{t('billing.discount')}</Th>
              <Th>{t('billing.for')}</Th>
              <Th>{t('billing.reason')}</Th>
              <Th>{t('billing.uses')}</Th>
              <Th>{t('payments.col.status')}</Th>
              <Th end>
                <span className="sr-only">{t('common.actions')}</span>
              </Th>
            </THead>
            <tbody>
              {discounts.data.map((d) => (
                <Tr key={d.id}>
                  <Td className="font-semibold">{discountText(t, d)}</Td>
                  <Td className="text-sm text-ink-2">{d.kind === 'DIRECT' ? clientName[d.clientId] ?? '—' : t('billing.anyClient')}</Td>
                  <Td className="max-w-64 text-sm text-ink-2">{d.reason}</Td>
                  <Td className="num text-sm">
                    {fmt.number(d.usedCount)}
                    {d.maxUses ? ` / ${fmt.number(d.maxUses)}` : ''}
                    {d.validUntil && <span className="block text-xs text-muted">{t('billing.validUntil', { date: fmt.date(d.validUntil) })}</span>}
                  </Td>
                  <Td>
                    <Badge tone={DISCOUNT_TONE[d.status]}>{t(`billing.discountStatus.${d.status}`)}</Badge>
                  </Td>
                  <Td end>
                    <div className="flex justify-end gap-1">
                      {d.status === 'PENDING_APPROVAL' && user.role === 'OWNER' && (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => act(d, 'approve')}>
                            {t('billing.approve')}
                          </Button>
                          <Button size="sm" variant="quiet" onClick={() => act(d, 'reject')}>
                            {t('billing.reject')}
                          </Button>
                        </>
                      )}
                      {['ACTIVE', 'PENDING_APPROVAL'].includes(d.status) && (
                        <Button size="sm" variant="quiet" onClick={() => act(d, 'disable')} className="text-bad hover:text-bad">
                          {t('billing.disable')}
                        </Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Section>
      )}
      {creating && <DiscountForm clients={clients.data ?? []} onClose={() => setCreating(false)} onDone={discounts.reload} />}
    </>
  )
}

function DiscountForm({ clients, onClose, onDone }) {
  const { t } = useI18n()
  const [form, setForm] = useState({ kind: 'CODE', clientId: '', code: '', off: 'percent', value: '', reason: '', maxUses: '', validUntil: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body = { kind: form.kind, reason: form.reason.trim() }
    if (form.kind === 'DIRECT') body.clientId = form.clientId
    else body.code = form.code.trim().toUpperCase()
    if (form.off === 'percent') body.percentOff = Number(form.value)
    else body.amountOff = Number(form.value)
    if (form.maxUses) body.maxUses = Number(form.maxUses)
    if (form.validUntil) body.validUntil = `${form.validUntil}T21:59:00.000Z`
    try {
      await api('/billing/discounts', { method: 'POST', body })
      onDone()
      onClose()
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
      title={t('billing.addDiscount')}
      width={520}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="discount-form" disabled={busy}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="discount-form" onSubmit={submit} className="grid grid-cols-2 gap-4">
        <div className="col-span-2">
          <Segmented
            label={t('billing.discount')}
            value={form.kind}
            onChange={(v) => setForm({ ...form, kind: v })}
            options={[
              ['CODE', t('billing.kind.CODE')],
              ['DIRECT', t('billing.kind.DIRECT')],
            ]}
          />
        </div>
        {form.kind === 'CODE' ? (
          <Field label={t('payments.discountCode')} hint={t('billing.codeHint')} value={form.code} onChange={set('code')} required pattern="[A-Za-z0-9\-]{3,32}" dir="ltr" className="col-span-2" />
        ) : (
          <SelectField label={t('payments.col.client')} value={form.clientId} onChange={set('clientId')} required className="col-span-2">
            <option value="">—</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.farm ? ` — ${c.farm.name}` : ''}
              </option>
            ))}
          </SelectField>
        )}
        <SelectField
          label={t('billing.offKind')}
          value={form.off}
          onChange={set('off')}
          options={[
            ['percent', t('billing.percent')],
            ['amount', t('billing.amount')],
          ]}
        />
        <Field
          label={form.off === 'percent' ? t('billing.percentValue') : t('payments.amountEgp')}
          type="number"
          min={form.off === 'percent' ? 1 : 0.01}
          max={form.off === 'percent' ? 100 : undefined}
          step={form.off === 'percent' ? 1 : 0.01}
          value={form.value}
          onChange={set('value')}
          required
        />
        <Field label={t('billing.maxUses')} hint={t('common.optional')} type="number" min={1} value={form.maxUses} onChange={set('maxUses')} />
        <Field label={t('billing.validUntilLabel')} hint={t('common.optional')} type="date" value={form.validUntil} onChange={set('validUntil')} />
        <TextArea label={t('billing.reason')} hint={t('billing.discountReasonHint')} value={form.reason} onChange={set('reason')} required minLength={3} maxLength={500} className="col-span-2" rows={2} />
        {error && (
          <Notice tone="bad" className="col-span-2">
            {errorText(t, error)}
          </Notice>
        )}
      </form>
    </Dialog>
  )
}

function BillingSettings() {
  const { user } = useAuth()
  const { t } = useI18n()
  const owner = user.role === 'OWNER'
  const { data, error, reload, setData } = useLoad(() => api('/billing/settings').then((d) => d.settings), [])
  const [state, setState] = useState(null)
  if (error && !data) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Loading />
  const set = (k, num) => (e) => setData({ ...data, [k]: num ? e.target.value : e.target.value })

  async function submit(e) {
    e.preventDefault()
    setState(null)
    const body = {
      instapay: data.instapay.trim(),
      vodafoneCash: data.vodafoneCash.trim(),
      trialDays: Number(data.trialDays),
      noticeDays: Number(data.noticeDays),
      graceDays: Number(data.graceDays),
      reviewHoldHours: Number(data.reviewHoldHours),
    }
    try {
      const d = await api('/billing/settings', { method: 'PUT', body })
      setData(d.settings)
      setState({ ok: true })
    } catch (err) {
      setState({ error: err })
    }
  }

  return (
    <Section className="max-w-[640px]">
      <form onSubmit={submit} className="grid grid-cols-2 gap-4 pt-4">
        {!owner && <Notice className="col-span-2">{t('billing.settingsOwnerOnly')}</Notice>}
        <Field label={t('payments.method.INSTAPAY')} value={data.instapay} onChange={set('instapay')} maxLength={100} disabled={!owner} dir="ltr" />
        <Field label={t('payments.method.VODAFONE_CASH')} value={data.vodafoneCash} onChange={set('vodafoneCash')} maxLength={100} disabled={!owner} dir="ltr" />
        <Field label={t('billing.trialDays')} type="number" min={0} max={365} value={data.trialDays} onChange={set('trialDays', true)} disabled={!owner} required />
        <Field label={t('billing.noticeDays')} type="number" min={0} max={60} value={data.noticeDays} onChange={set('noticeDays', true)} disabled={!owner} required />
        <Field label={t('billing.graceDays')} type="number" min={0} max={60} value={data.graceDays} onChange={set('graceDays', true)} disabled={!owner} required />
        <Field label={t('billing.holdHours')} hint={t('billing.holdHint')} type="number" min={0} max={720} value={data.reviewHoldHours} onChange={set('reviewHoldHours', true)} disabled={!owner} required />
        {state?.error && <Notice tone="bad" className="col-span-2">{errorText(t, state.error)}</Notice>}
        {state?.ok && <Notice tone="ok" className="col-span-2">{t('common.saved')}</Notice>}
        {owner && (
          <div className="col-span-2 flex justify-end">
            <Button type="submit">{t('common.save')}</Button>
          </div>
        )}
      </form>
    </Section>
  )
}

function monthsAgo(n) {
  const d = new Date()
  d.setMonth(d.getMonth() - n, 1)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d)
}
function todayCairo() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
}

function Income() {
  const { t, fmt } = useI18n()
  const [range, setRange] = useState({ from: monthsAgo(11), to: todayCairo() })
  const { data, error, reload } = useLoad(() => api(incomeQuery(range.from, range.to)), [range.from, range.to])
  const [exportError, setExportError] = useState(null)

  async function exportXlsx() {
    setExportError(null)
    try {
      await download(`${incomeQuery(range.from, range.to)}&format=xlsx`, 'smart-farm-income.xlsx')
    } catch (err) {
      setExportError(err)
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field size="sm" label={t('billing.from')} type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} className="w-44" />
        <Field size="sm" label={t('billing.to')} type="date" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} className="w-44" />
        <div className="flex gap-2">
          <Button variant="secondary" onClick={exportXlsx}>
            {t('reports.excel')}
          </Button>
          <Link to={`/billing/income/print?from=${range.from}&to=${range.to}`}>
            <Button variant="secondary">{t('reports.print')}</Button>
          </Link>
        </div>
      </div>
      {exportError && <Notice tone="bad" className="mb-4">{errorText(t, exportError)}</Notice>}
      {error && !data ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-6">
          <Figures
            items={[
              [t('billing.income'), t('payments.money', { value: fmt.number(data.totals.approvedAmount, 2) })],
              [t('billing.approvedCount'), fmt.number(data.totals.approvedCount)],
              [t('billing.pendingNow'), fmt.number(data.totals.pendingCount)],
              [t('billing.rejectedCount'), fmt.number(data.totals.rejectedCount)],
            ]}
          />
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <Section title={t('billing.byMonth')}>
              <IncomeChart byMonth={data.byMonth} />
            </Section>
            <Section title={t('billing.clientsByState')} flush>
              <Table minWidth={260}>
                <THead>
                  <Th>{t('payments.col.status')}</Th>
                  <Th end>{t('billing.clients')}</Th>
                </THead>
                <tbody>
                  {Object.entries(data.clients).map(([state, n]) => (
                    <Tr key={state}>
                      <Td>
                        <Badge tone={STATE_TONE[state]}>{t(`subscriptionPage.state.${state}`)}</Badge>
                      </Td>
                      <Td end className="num">{fmt.number(n)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Section>
          </div>
          <Section title={t('billing.approvedPayments')} flush>
            {data.payments.length === 0 ? (
              <Empty className="px-4 py-3">{t('payments.none')}</Empty>
            ) : (
              <Table minWidth={760}>
                <THead>
                  <Th>{t('billing.approvedOn')}</Th>
                  <Th>{t('payments.col.client')}</Th>
                  <Th>{t('payments.col.method')}</Th>
                  <Th end>{t('payments.col.amount')}</Th>
                  <Th>{t('payments.col.period')}</Th>
                </THead>
                <tbody>
                  {data.payments.map((p) => (
                    <Tr key={p.id}>
                      <Td className="num text-sm text-ink-2">{fmt.date(p.reviewedAt, { day: 'numeric', month: 'short', year: 'numeric' })}</Td>
                      <Td>
                        <p className="font-semibold">{p.client}</p>
                        <p className="text-xs text-muted">{p.farm ?? p.email}</p>
                      </Td>
                      <Td className="text-sm">{t(`payments.method.${p.method}`)}</Td>
                      <Td end className="num">{t('payments.money', { value: fmt.number(Number(p.amount), 2) })}</Td>
                      <Td className="num text-sm text-ink-2">{p.periodStart ? `${fmt.date(p.periodStart)} – ${fmt.date(p.periodEnd)}` : '—'}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Section>
        </div>
      )}
    </>
  )
}

export function IncomeChart({ byMonth, height = 240, emptyText }) {
  const { t, fmt } = useI18n()
  const ch = useChartTheme()
  if (!byMonth.length) return <Empty className="py-6">{emptyText ?? t('payments.none')}</Empty>
  const data = byMonth.map((m) => ({ label: fmt.date(`${m.month}-15T12:00:00Z`, { month: 'short', year: '2-digit' }), amount: m.amount }))
  return (
    <div style={{ height }} dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid {...ch.grid} />
          <XAxis dataKey="label" {...ch.xAxis} />
          <YAxis tickFormatter={(v) => fmt.number(v)} {...ch.yAxis} width={56} />
          <Tooltip {...ch.tooltip} cursor={{ fill: ch.c.line, opacity: 0.35 }} formatter={(v) => [t('payments.money', { value: fmt.number(v, 2) }), '']} />
          <Bar dataKey="amount" fill={ch.c.primary} barSize={18} radius={[2, 2, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
