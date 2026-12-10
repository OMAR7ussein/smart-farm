import { useState } from 'react'
import { ApiError, api } from '../api/client'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { isStaff } from '../shell/access'
import { Badge, Dot } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { Check, Field } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { Empty, Loading, PageHeader, Section } from '../ui/Page'
import { Table, THead, Td, Th, Tr } from '../ui/Table'
import { errorText } from '../ui/errors'

// Farms. Staff see every farm, add, change, disable and delete them; a
// Client changes their own farm's name, location, maximum run time and the
// automatic-mode pulse settings (advanced, for an existing farm).
export function Farms() {
  const { user } = useAuth()
  const { farms, farm, loading, selectFarm, reloadFarms, readOnly } = useFarm()
  const { t, fmt } = useI18n()
  const [editing, setEditing] = useState(null) // farm, or {} for a new one
  const [removing, setRemoving] = useState(null)

  if (loading) return <Loading />

  if (!isStaff(user)) {
    if (!farm) return <Empty>{t('farms.noFarm')}</Empty>
    return (
      <>
        <PageHeader title={t('farms.myFarm')} sub={farm.name} />
        <Section title={t('farms.settings')} className="max-w-[560px]">
          <FarmFormBody farm={farm} staff={false} readOnly={readOnly} onSaved={reloadFarms} />
        </Section>
      </>
    )
  }

  return (
    <>
      <PageHeader title={t('farms.title')} actions={<Button onClick={() => setEditing({})}>{t('farms.add')}</Button>} />
      {farms.length === 0 ? (
        <Empty>{t('farms.none')}</Empty>
      ) : (
        <Section title={t('farms.all')} aside={<span className="num">{fmt.number(farms.length)}</span>} flush>
          <Table minWidth={760}>
            <THead>
              <Th>{t('farms.col.name')}</Th>
              <Th>{t('farms.col.location')}</Th>
              <Th end>{t('farms.col.plots')}</Th>
              <Th>{t('farms.col.controller')}</Th>
              <Th>{t('farms.col.maxRun')}</Th>
              <Th end>
                <span className="sr-only">{t('common.actions')}</span>
              </Th>
            </THead>
            <tbody>
              {farms.map((f) => (
                <Tr key={f.id} className={f.id === farm?.id ? 'bg-primary-soft/60' : ''}>
                  <Td>
                    <span className="font-semibold">{f.name}</span>
                    {!f.active && <Badge tone="bad" className="ms-2">{t('farms.disabled')}</Badge>}
                    {f.id === farm?.id && <span className="ms-2 text-xs text-primary">{t('farms.shown')}</span>}
                  </Td>
                  <Td className="text-ink-2">{f.location ?? '—'}</Td>
                  <Td end className="num">{fmt.number(f.plotCount)}</Td>
                  <Td>
                    {f.controller ? (
                      <span className="inline-flex items-center gap-1.5 text-sm">
                        <Dot tone={f.controller.status === 'ONLINE' ? 'ok' : 'bad'} />
                        {t(`devices.status.${f.controller.status}`)}
                      </span>
                    ) : (
                      <span className="text-sm text-muted">{t('farms.noController')}</span>
                    )}
                  </Td>
                  <Td className="num text-sm text-ink-2">{fmt.duration(f.maxRunS)}</Td>
                  <Td end>
                    <div className="flex justify-end gap-1">
                      {f.id !== farm?.id && (
                        <Button variant="quiet" size="sm" onClick={() => selectFarm(f.id)}>
                          {t('farms.show')}
                        </Button>
                      )}
                      <Button variant="quiet" size="sm" onClick={() => setEditing(f)}>
                        {t('common.edit')}
                      </Button>
                      <Button variant="quiet" size="sm" onClick={() => setRemoving(f)} className="text-bad hover:text-bad">
                        {t('common.delete')}
                      </Button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Section>
      )}

      {editing && (
        <Dialog open onClose={() => setEditing(null)} title={editing.id ? t('farms.editTitle', { name: editing.name }) : t('farms.add')}>
          <FarmFormBody
            farm={editing.id ? editing : null}
            staff
            onSaved={async (f) => {
              await reloadFarms()
              if (!editing.id) selectFarm(f.id)
              setEditing(null)
            }}
            onCancel={() => setEditing(null)}
          />
        </Dialog>
      )}
      <RemoveFarm farm={removing} onClose={() => setRemoving(null)} onRemoved={reloadFarms} />
    </>
  )
}

function FarmFormBody({ farm, staff, readOnly = false, onSaved, onCancel }) {
  const { t } = useI18n()
  const [form, setForm] = useState({
    name: farm?.name ?? '',
    location: farm?.location ?? '',
    maxRunMin: (farm?.maxRunS ?? 300) / 60,
    active: farm?.active ?? true,
    autoPulseLiters: farm?.autoPulseLiters ?? 0.2,
    autoSoakMin: farm?.autoSoakMin ?? 3,
    autoMaxPulses: farm?.autoMaxPulses ?? 10,
    autoMaxCycleLiters: farm?.autoMaxCycleLiters ?? 2,
  })
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setState(null)
    const body = { name: form.name.trim(), location: form.location.trim() || null, maxRunS: Math.round(Number(form.maxRunMin) * 60) }
    if (staff && farm) body.active = form.active
    if (farm) {
      for (const k of ['autoPulseLiters', 'autoSoakMin', 'autoMaxPulses', 'autoMaxCycleLiters']) body[k] = Number(form[k])
    }
    try {
      const d = farm ? await api(`/farms/${farm.id}`, { method: 'PATCH', body }) : await api('/farms', { method: 'POST', body })
      setState({ ok: true })
      await onSaved(d.farm)
    } catch (err) {
      setState({ error: err })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t('farms.col.name')} value={form.name} onChange={set('name')} required maxLength={100} disabled={readOnly} />
      <Field label={t('farms.col.location')} hint={t('common.optional')} value={form.location} onChange={set('location')} maxLength={200} disabled={readOnly} />
      <Field
        label={t('farms.maxRun')}
        hint={t('farms.maxRunHint')}
        type="number"
        min={0.5}
        max={60}
        step={0.5}
        value={form.maxRunMin}
        onChange={set('maxRunMin')}
        required
        disabled={readOnly}
      />
      {farm && (
        <details className="rounded-md border border-line px-3 py-2">
          <summary className="cursor-pointer font-semibold">{t('farms.auto.title')}</summary>
          <div className="mt-3 flex flex-col gap-4">
            <p className="text-sm text-ink-2">{t('farms.auto.note')}</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label={t('farms.auto.pulseLiters')} type="number" min={0.05} max={50} step={0.05} value={form.autoPulseLiters} onChange={set('autoPulseLiters')} required disabled={readOnly} />
              <Field label={t('farms.auto.soakMin')} type="number" min={0.5} max={120} step={0.5} value={form.autoSoakMin} onChange={set('autoSoakMin')} required disabled={readOnly} />
              <Field label={t('farms.auto.maxPulses')} type="number" min={1} max={50} step={1} value={form.autoMaxPulses} onChange={set('autoMaxPulses')} required disabled={readOnly} />
              <Field label={t('farms.auto.maxCycleLiters')} type="number" min={0.1} max={100} step={0.1} value={form.autoMaxCycleLiters} onChange={set('autoMaxCycleLiters')} required disabled={readOnly} />
            </div>
            <p className="text-sm text-muted">{t('farms.auto.limitsHint')}</p>
          </div>
        </details>
      )}
      {staff && farm && <Check label={t('farms.active')} hint={t('farms.activeHint')} checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />}
      {state?.error && <Notice tone="bad">{errorText(t, state.error)}</Notice>}
      {state?.ok && !onCancel && <Notice tone="ok">{t('common.saved')}</Notice>}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
        <Button type="submit" disabled={busy || readOnly}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  )
}

/** Deleting a farm removes its plots, history and schedules: the name must be typed to confirm. */
function RemoveFarm({ farm, onClose, onRemoved }) {
  const { t } = useI18n()
  const [typed, setTyped] = useState('')
  return (
    <ConfirmDialog
      open={Boolean(farm)}
      onClose={() => {
        setTyped('')
        onClose()
      }}
      title={t('farms.removeTitle', { name: farm?.name })}
      body={
        <div className="flex flex-col gap-3">
          <p>{t('farms.removeBody')}</p>
          <Field label={t('farms.typeName')} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
      }
      confirmLabel={t('common.delete')}
      danger
      onConfirm={async () => {
        if (typed.trim() !== farm.name) throw new ApiError(400, 'NAME_MISMATCH')
        await api(`/farms/${farm.id}`, { method: 'DELETE' })
        setTyped('')
        await onRemoved()
      }}
    />
  )
}
