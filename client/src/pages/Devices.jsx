import { useState } from 'react'
import { api } from '../api/client'
import { useLoad } from '../api/useLoad'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { isStaff } from '../shell/access'
import { Badge, Dot } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { Check, Field, SelectField } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { Empty, LoadError, Loading, PageHeader, Section } from '../ui/Page'
import { Table, THead, Td, Th, Tr } from '../ui/Table'
import { errorText } from '../ui/errors'

// The farm's Raspberry Pi (controller) and the parts wired to it. Seen by
// staff, the Client and Members with viewDevices. Only staff register / link
// controllers and add, change or remove parts.
const STATUS_TONE = { ONLINE: 'ok', OFFLINE: 'neutral', MALFUNCTION: 'bad' }

export function Devices() {
  const { user } = useAuth()
  const { farm: picked } = useFarm()
  const { t } = useI18n()
  const staff = isStaff(user)
  const { data, error, reload, setData } = useLoad(async () => {
    if (!picked) return null
    const [farm, devices, plots] = await Promise.all([
      api(`/farms/${picked.id}`),
      api(`/farms/${picked.id}/devices`),
      api(`/farms/${picked.id}/plots`),
    ])
    return { farm: farm.farm, devices: devices.devices, plots: plots.plots }
  }, [picked?.id], { live: { farmId: picked?.id, types: ['controller', 'telemetry'] } })
  const [editing, setEditing] = useState(null)
  const [removing, setRemoving] = useState(null)

  if (!picked) return <Empty>{t('farms.noFarm')}</Empty>
  if (error && !data) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Loading />

  const { farm, devices, plots } = data
  const plotName = Object.fromEntries(plots.map((p) => [p.id, p.name]))
  const replace = (d) => setData((x) => ({ ...x, devices: [...x.devices.filter((y) => y.id !== d.id), d].sort((a, b) => a.key.localeCompare(b.key)) }))

  return (
    <>
      <PageHeader title={t('devices.title')} sub={farm.name} />
      <div className="flex flex-col gap-6">
        <ControllerSection farm={farm} staff={staff} onChanged={reload} />

        <Section
          title={t('devices.parts')}
          aside={
            staff && (
              <Button size="sm" variant="secondary" onClick={() => setEditing({})}>
                {t('devices.add')}
              </Button>
            )
          }
          flush
        >
          {devices.length === 0 ? (
            <Empty className="px-4 py-3">{t('devices.none')}</Empty>
          ) : (
            <Table minWidth={720}>
              <THead>
                <Th>{t('devices.col.name')}</Th>
                <Th>{t('devices.col.key')}</Th>
                <Th>{t('devices.col.type')}</Th>
                <Th>{t('devices.col.plot')}</Th>
                <Th>{t('devices.col.status')}</Th>
                <Th>{t('devices.col.lastSeen')}</Th>
                {staff && (
                  <Th end>
                    <span className="sr-only">{t('common.actions')}</span>
                  </Th>
                )}
              </THead>
              <tbody>
                {devices.map((d) => (
                  <DeviceRow key={d.id} device={d} plotName={plotName} onEdit={staff ? () => setEditing(d) : null} onRemove={staff ? () => setRemoving(d) : null} />
                ))}
              </tbody>
            </Table>
          )}
        </Section>
      </div>

      {editing && (
        <DeviceForm
          device={editing.id ? editing : null}
          farmId={farm.id}
          plots={plots}
          onClose={() => setEditing(null)}
          onSaved={(d) => {
            replace(d)
            setEditing(null)
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={t('devices.removeTitle', { name: removing?.name })}
        confirmLabel={t('common.delete')}
        danger
        onConfirm={async () => {
          await api(`/devices/${removing.id}`, { method: 'DELETE' })
          setData((x) => ({ ...x, devices: x.devices.filter((y) => y.id !== removing.id) }))
        }}
      />
    </>
  )
}

function DeviceRow({ device: d, plotName, onEdit, onRemove }) {
  const { t, fmt } = useI18n()
  return (
    <Tr>
      <Td className="font-semibold">{d.name}</Td>
      <Td className="font-mono text-sm text-ink-2" dir="ltr">
        {d.key}
      </Td>
      <Td className="text-ink-2">{t(`devices.types.${d.type}`)}</Td>
      <Td className="text-ink-2">{d.plotId ? plotName[d.plotId] : '—'}</Td>
      <Td>
        <Badge tone={STATUS_TONE[d.status]}>{t(`devices.status.${d.status}`)}</Badge>
      </Td>
      <Td className="num text-sm text-ink-2">{fmt.relative(d.lastSeenAt)}</Td>
      {(onEdit || onRemove) && (
        <Td end>
          <div className="flex justify-end gap-1">
            <Button variant="quiet" size="sm" onClick={onEdit}>
              {t('common.edit')}
            </Button>
            <Button variant="quiet" size="sm" onClick={onRemove} className="text-bad hover:text-bad">
              {t('common.delete')}
            </Button>
          </div>
        </Td>
      )}
    </Tr>
  )
}

function ControllerSection({ farm, staff, onChanged }) {
  const { t, fmt } = useI18n()
  const c = farm.controller
  const [dialog, setDialog] = useState(null) // 'link' | 'rename' | 'unlink' | 'rotate' | 'delete'
  const [secret, setSecret] = useState(null)

  return (
    <Section
      title={t('devices.controller')}
      aside={
        staff &&
        (c ? (
          <>
            <Button size="sm" variant="quiet" onClick={() => setDialog('rename')}>
              {t('devices.rename')}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setDialog('rotate')}>
              {t('devices.rotate')}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setDialog('unlink')}>
              {t('devices.unlink')}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setDialog('link')}>
            {t('devices.link')}
          </Button>
        ))
      }
    >
      {!c ? (
        <Empty>{staff ? t('devices.noControllerStaff') : t('dashboard.noController')}</Empty>
      ) : (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
          <Item label={t('devices.col.status')}>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Dot tone={c.status === 'ONLINE' ? 'ok' : 'bad'} />
              {t(`devices.status.${c.status}`)}
            </span>
          </Item>
          <Item label={t('devices.col.lastSeen')}>{fmt.relative(c.lastSeenAt)}</Item>
          {c.deviceId && (
            <Item label={t('devices.deviceId')}>
              <span className="font-mono" dir="ltr">
                {c.deviceId}
              </span>
            </Item>
          )}
          {c.deviceId && <Item label={t('devices.version')}>{c.version ?? '—'}{c.simulated && <Badge className="ms-2">{t('devices.simulated')}</Badge>}</Item>}
        </dl>
      )}

      {dialog === 'link' && (
        <LinkController
          farm={farm}
          onClose={() => setDialog(null)}
          onDone={(s) => {
            setDialog(null)
            if (s) setSecret(s)
            onChanged()
          }}
        />
      )}
      {dialog === 'rename' && <RenameController controller={c} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onChanged() }} />}
      <ConfirmDialog
        open={dialog === 'unlink'}
        onClose={() => setDialog(null)}
        title={t('devices.unlinkTitle')}
        body={t('devices.unlinkBody')}
        confirmLabel={t('devices.unlink')}
        danger
        onConfirm={async () => {
          await api(`/controllers/${c.id}`, { method: 'PATCH', body: { farmId: null } })
          onChanged()
        }}
      />
      <ConfirmDialog
        open={dialog === 'rotate'}
        onClose={() => setDialog(null)}
        title={t('devices.rotateTitle')}
        body={t('devices.rotateBody')}
        confirmLabel={t('devices.rotate')}
        onConfirm={async () => {
          const d = await api(`/controllers/${c.id}/rotate-secret`, { method: 'POST' })
          setSecret({ deviceId: c.deviceId, secret: d.secret })
        }}
      />
      {secret && <SecretDialog {...secret} onClose={() => setSecret(null)} />}
    </Section>
  )
}

function Item({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="num mt-0.5 truncate">{children}</dd>
    </div>
  )
}

/** Link an existing unlinked controller, or register a new one (its secret is shown once). */
function LinkController({ farm, onClose, onDone }) {
  const { t } = useI18n()
  const free = useLoad(() => api('/controllers').then((d) => d.controllers.filter((c) => !c.farmId)), [])
  const [mode, setMode] = useState('new')
  const [pick, setPick] = useState('')
  const [form, setForm] = useState({ deviceId: '', name: '', simulated: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (mode === 'existing') {
        await api(`/controllers/${pick}`, { method: 'PATCH', body: { farmId: farm.id } })
        onDone(null)
      } else {
        const body = { deviceId: form.deviceId.trim(), farmId: farm.id, simulated: form.simulated, ...(form.name.trim() && { name: form.name.trim() }) }
        const d = await api('/controllers', { method: 'POST', body })
        onDone({ deviceId: d.controller.deviceId, secret: d.secret })
      }
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const options = free.data ?? []
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('devices.link')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="controller-form" disabled={busy || (mode === 'existing' && !pick)}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="controller-form" onSubmit={submit} className="flex flex-col gap-4">
        {options.length > 0 && (
          <SelectField
            label={t('devices.linkHow')}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            options={[
              ['new', t('devices.linkNew')],
              ['existing', t('devices.linkExisting')],
            ]}
          />
        )}
        {mode === 'existing' ? (
          <SelectField label={t('devices.controller')} value={pick} onChange={(e) => setPick(e.target.value)} required>
            <option value="">—</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.deviceId}
                {c.name ? ` — ${c.name}` : ''}
              </option>
            ))}
          </SelectField>
        ) : (
          <>
            <Field
              label={t('devices.deviceId')}
              hint={t('devices.deviceIdHint')}
              value={form.deviceId}
              onChange={(e) => setForm({ ...form, deviceId: e.target.value })}
              required
              pattern="[a-z0-9][a-z0-9\-]{2,31}"
              dir="ltr"
            />
            <Field label={t('devices.controllerName')} hint={t('common.optional')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100} />
            <Check label={t('devices.simulatedLabel')} checked={form.simulated} onChange={(e) => setForm({ ...form, simulated: e.target.checked })} />
          </>
        )}
        {error && <Notice tone="bad">{errorText(t, error)}</Notice>}
      </form>
    </Dialog>
  )
}

function RenameController({ controller, onClose, onDone }) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const [error, setError] = useState(null)
  async function submit(e) {
    e.preventDefault()
    try {
      await api(`/controllers/${controller.id}`, { method: 'PATCH', body: { name: name.trim() } })
      onDone()
    } catch (err) {
      setError(err)
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('devices.rename')}
      width={400}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="rename-form" disabled={!name.trim()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="rename-form" onSubmit={submit} className="flex flex-col gap-3">
        <Field label={t('devices.controllerName')} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        {error && <Notice tone="bad">{errorText(t, error)}</Notice>}
      </form>
    </Dialog>
  )
}

/** The MQTT password, shown once. Only its hash is kept on the server. */
function SecretDialog({ deviceId, secret, onClose }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const text = `device:\n  id: ${deviceId}\n  secret: ${secret}`
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('devices.secretTitle')}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true))}
          >
            {copied ? t('devices.copied') : t('devices.copy')}
          </Button>
          <Button onClick={onClose}>{t('devices.secretDone')}</Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-ink-2">{t('devices.secretNote')}</p>
      <pre dir="ltr" className="overflow-x-auto rounded-md border border-line bg-surface-2 p-3 font-mono text-sm">
        {text}
      </pre>
    </Dialog>
  )
}

function DeviceForm({ device, farmId, plots, onClose, onSaved }) {
  const { t } = useI18n()
  const [form, setForm] = useState({ name: device?.name ?? '', key: device?.key ?? '', type: device?.type ?? 'SENSOR', plotId: device?.plotId ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body = { name: form.name.trim(), key: form.key.trim(), type: form.type, plotId: form.plotId || null }
    try {
      const d = device ? await api(`/devices/${device.id}`, { method: 'PATCH', body }) : await api(`/farms/${farmId}/devices`, { method: 'POST', body })
      onSaved(d.device)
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
      title={device ? t('devices.editTitle', { name: device.name }) : t('devices.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="device-form" disabled={busy}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="device-form" onSubmit={submit} className="grid grid-cols-2 gap-4">
        <Field label={t('devices.col.name')} value={form.name} onChange={set('name')} required maxLength={100} className="col-span-2" />
        <Field label={t('devices.col.key')} hint={t('devices.keyHint')} value={form.key} onChange={set('key')} required pattern="[a-z0-9\-]{1,40}" dir="ltr" />
        <SelectField label={t('devices.col.type')} value={form.type} onChange={set('type')} options={['ADC', 'SENSOR', 'ACTUATOR'].map((x) => [x, t(`devices.types.${x}`)])} />
        <SelectField label={t('devices.col.plot')} value={form.plotId} onChange={set('plotId')} className="col-span-2">
          <option value="">{t('devices.noPlot')}</option>
          {plots.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectField>
        {error && (
          <Notice tone="bad" className="col-span-2">
            {errorText(t, error)}
          </Notice>
        )}
      </form>
    </Dialog>
  )
}
