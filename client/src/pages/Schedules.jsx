import { useState } from 'react'
import { api } from '../api/client'
import { useLoad } from '../api/useLoad'
import { useI18n } from '../i18n/I18nProvider'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { Check, Field, SelectField, Segmented } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { Empty, LoadError, Loading, Section } from '../ui/Page'
import { Table, THead, Td, Th, Tr } from '../ui/Table'
import { errorText } from '../ui/errors'

// "Scheduled" section of Irrigation Control. The list shows only schedules
// of plots the user controls; the Pi runs them in the farm's local time even
// when the server is down. Pausing keeps a schedule without running it.
const WEEKDAYS = [6, 0, 1, 2, 3, 4, 5] // Saturday first, as on an Egyptian calendar; 0 = Sunday (JS getDay)

export function Schedules({ farm, plots, readOnly }) {
  const { t, fmt } = useI18n()
  const { data, error, reload, setData } = useLoad(() => api(`/farms/${farm.id}/schedules`).then((d) => d.schedules), [farm.id])
  const [editing, setEditing] = useState(null) // schedule, or {} for a new one
  const [removing, setRemoving] = useState(null)
  const [rowError, setRowError] = useState(null)
  const plotName = Object.fromEntries(plots.map((p) => [p.id, p.name]))

  const replace = (s) => setData((list) => [...list.filter((x) => x.id !== s.id), s].sort((a, b) => a.startTime.localeCompare(b.startTime)))

  async function togglePause(s) {
    setRowError(null)
    try {
      const d = await api(`/schedules/${s.id}`, { method: 'PATCH', body: { paused: !s.paused } })
      replace(d.schedule)
    } catch (err) {
      setRowError(errorText(t, err))
    }
  }

  return (
    <Section
      title={t('schedules.title')}
      aside={
        plots.length > 0 && (
          <Button size="sm" variant="secondary" onClick={() => setEditing({})} disabled={readOnly}>
            {t('schedules.add')}
          </Button>
        )
      }
      flush
    >
      {rowError && <Notice tone="bad" className="mx-4 my-2">{rowError}</Notice>}
      {error ? (
        <div className="p-4">
          <LoadError error={error} onRetry={reload} />
        </div>
      ) : !data ? (
        <div className="p-4">
          <Loading />
        </div>
      ) : data.length === 0 ? (
        <Empty className="px-4 py-3">{t('schedules.none')}</Empty>
      ) : (
        <Table minWidth={760}>
          <THead>
            <Th>{t('schedules.col.plot')}</Th>
            <Th>{t('schedules.col.time')}</Th>
            <Th>{t('schedules.col.repeat')}</Th>
            <Th end>{t('schedules.col.liters')}</Th>
            <Th>{t('schedules.col.next')}</Th>
            <Th end>
              <span className="sr-only">{t('common.actions')}</span>
            </Th>
          </THead>
          <tbody>
            {data.map((s) => (
              <Tr key={s.id} className={s.paused ? 'text-muted' : ''}>
                <Td className="font-semibold">{plotName[s.plotId] ?? '—'}</Td>
                <Td className="num">{fmt.clock(s.startTime)}</Td>
                <Td className="text-sm">{repeatText(t, fmt, s)}</Td>
                <Td end className="num">{t('common.liters', { value: fmt.number(s.liters, 1) })}</Td>
                <Td className="num text-sm">
                  {s.paused ? <Badge>{t('schedules.paused')}</Badge> : s.nextRunAt ? fmt.dateTime(s.nextRunAt) : <span className="text-muted">{t('schedules.finished')}</span>}
                </Td>
                <Td end>
                  {!readOnly && (
                    <div className="flex justify-end gap-1">
                      <Button variant="quiet" size="sm" onClick={() => togglePause(s)}>
                        {s.paused ? t('schedules.resume') : t('schedules.pause')}
                      </Button>
                      <Button variant="quiet" size="sm" onClick={() => setEditing(s)}>
                        {t('common.edit')}
                      </Button>
                      <Button variant="quiet" size="sm" onClick={() => setRemoving(s)} className="text-bad hover:text-bad">
                        {t('common.delete')}
                      </Button>
                    </div>
                  )}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}

      {editing && (
        <ScheduleForm
          schedule={editing.id ? editing : null}
          farmId={farm.id}
          plots={plots}
          onClose={() => setEditing(null)}
          onSaved={(s) => {
            replace(s)
            setEditing(null)
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={t('schedules.removeTitle')}
        body={removing && t('schedules.removeBody', { plot: plotName[removing.plotId] ?? '', time: fmt.clock(removing.startTime) })}
        confirmLabel={t('common.delete')}
        danger
        onConfirm={async () => {
          await api(`/schedules/${removing.id}`, { method: 'DELETE' })
          setData((list) => list.filter((x) => x.id !== removing.id))
        }}
      />
    </Section>
  )
}

function repeatText(t, fmt, s) {
  const range = () => {
    if (s.startDate && s.endDate) return ' ' + t('schedules.between', { from: fmt.date(s.startDate), to: fmt.date(s.endDate) })
    if (s.startDate) return ' ' + t('schedules.from', { from: fmt.date(s.startDate) })
    if (s.endDate) return ' ' + t('schedules.until', { to: fmt.date(s.endDate) })
    return ''
  }
  if (s.repeat === 'ONCE') return t('schedules.onceOn', { date: fmt.date(s.onceDate, { weekday: 'short', day: 'numeric', month: 'short' }) })
  if (s.repeat === 'DAILY') return t('schedules.daily') + range()
  const days = WEEKDAYS.filter((d) => s.weekdays.includes(d)).map((d) => t(`weekdays.${d}`))
  return t('schedules.weeklyOn', { days: days.join('، ') }) + range()
}

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
}

function ScheduleForm({ schedule, farmId, plots, onClose, onSaved }) {
  const { t } = useI18n()
  const [form, setForm] = useState({
    plotId: schedule?.plotId ?? plots[0]?.id ?? '',
    startTime: schedule?.startTime ?? '06:00',
    liters: schedule?.liters ?? 2,
    repeat: schedule?.repeat ?? 'DAILY',
    onceDate: schedule?.onceDate ?? today(),
    weekdays: schedule?.weekdays ?? [],
    startDate: schedule?.startDate ?? '',
    endDate: schedule?.endDate ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const toggleDay = (d) => setForm({ ...form, weekdays: form.weekdays.includes(d) ? form.weekdays.filter((x) => x !== d) : [...form.weekdays, d] })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    // Only the fields of the chosen repeat type are sent (the server refuses the others).
    const body = { plotId: form.plotId, startTime: form.startTime, liters: Number(form.liters), repeat: form.repeat }
    if (form.repeat === 'ONCE') body.onceDate = form.onceDate
    else {
      body.startDate = form.startDate || null
      body.endDate = form.endDate || null
      if (form.repeat === 'WEEKLY') body.weekdays = [...form.weekdays].sort()
    }
    if (schedule) {
      if (form.repeat !== 'ONCE') body.onceDate = null
      if (form.repeat !== 'WEEKLY') body.weekdays = []
      if (form.repeat === 'ONCE') Object.assign(body, { startDate: null, endDate: null })
    }
    try {
      const d = schedule
        ? await api(`/schedules/${schedule.id}`, { method: 'PATCH', body })
        : await api(`/farms/${farmId}/schedules`, { method: 'POST', body })
      onSaved(d.schedule)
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
      title={schedule ? t('schedules.editTitle') : t('schedules.add')}
      width={520}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="schedule-form" disabled={busy || (form.repeat === 'WEEKLY' && !form.weekdays.length)}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="schedule-form" onSubmit={submit} className="grid grid-cols-2 gap-4">
        <SelectField
          label={t('schedules.col.plot')}
          value={form.plotId}
          onChange={set('plotId')}
          options={plots.map((p) => [p.id, p.name])}
          className="col-span-2"
        />
        <Field label={t('schedules.time')} type="time" value={form.startTime} onChange={set('startTime')} required />
        <Field label={t('irrigation.liters')} type="number" min={0.1} max={100} step={0.1} value={form.liters} onChange={set('liters')} required />
        <div className="col-span-2 flex flex-col gap-1">
          <span className="text-sm font-semibold text-ink-2">{t('schedules.col.repeat')}</span>
          <Segmented
            label={t('schedules.col.repeat')}
            value={form.repeat}
            onChange={(v) => setForm({ ...form, repeat: v })}
            options={['ONCE', 'DAILY', 'WEEKLY'].map((r) => [r, t(`schedules.repeat.${r}`)])}
          />
        </div>
        {form.repeat === 'ONCE' && <Field label={t('schedules.date')} type="date" min={today()} value={form.onceDate} onChange={set('onceDate')} required />}
        {form.repeat === 'WEEKLY' && (
          <fieldset className="col-span-2">
            <legend className="mb-1.5 text-sm font-semibold text-ink-2">{t('schedules.days')}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {WEEKDAYS.map((d) => (
                <Check key={d} label={t(`weekdays.${d}`)} checked={form.weekdays.includes(d)} onChange={() => toggleDay(d)} />
              ))}
            </div>
          </fieldset>
        )}
        {form.repeat !== 'ONCE' && (
          <>
            <Field label={t('schedules.startDate')} hint={t('common.optional')} type="date" value={form.startDate} onChange={set('startDate')} />
            <Field label={t('schedules.endDate')} hint={t('common.optional')} type="date" min={form.startDate || undefined} value={form.endDate} onChange={set('endDate')} />
          </>
        )}
        <p className="col-span-2 text-xs text-muted">{t('schedules.note')}</p>
        {error && (
          <Notice tone="bad" className="col-span-2">
            {errorText(t, error)}
          </Notice>
        )}
      </form>
    </Dialog>
  )
}
