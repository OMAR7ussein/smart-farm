import { useState } from 'react'
import { api } from '../api/client'
import { useLoad } from '../api/useLoad'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { isStaff } from '../shell/access'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { Check, Field, SelectField, Segmented } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { Empty, LoadError, Loading, PageHeader, Section } from '../ui/Page'
import { Table, THead, Td, Th, Tr } from '../ui/Table'
import { errorText } from '../ui/errors'

// Accounts. The Owner manages everyone but the Owner; Admins manage Clients
// and Members; a Client manages the Members of their farm and what each may
// do per plot. New accounts get an invite email, or a temporary password
// handed over in person (the user must replace it at first sign-in).
const CREATABLE = { OWNER: ['ADMIN', 'CLIENT', 'MEMBER'], ADMIN: ['CLIENT', 'MEMBER'], CLIENT: ['MEMBER'] }
const PLOT_PERMS = ['viewReports', 'controlIrrigation', 'editPlots']

export function Users() {
  const { user } = useAuth()
  const { farms, readOnly } = useFarm()
  const { t, fmt } = useI18n()
  const staff = isStaff(user)
  const [role, setRole] = useState('all')
  const [farmFilter, setFarmFilter] = useState('all')
  const { data, error, reload, setData } = useLoad(() => {
    const q = new URLSearchParams()
    if (staff && role !== 'all') q.set('role', role)
    if (staff && farmFilter !== 'all') q.set('farmId', farmFilter)
    return api(`/users?${q}`).then((d) => d.users)
  }, [role, farmFilter, staff])
  const [editing, setEditing] = useState(null) // user, or {} for a new one
  const [action, setAction] = useState(null) // { kind, user }
  const [message, setMessage] = useState(null)

  const replace = (u) => setData((list) => (list.some((x) => x.id === u.id) ? list.map((x) => (x.id === u.id ? u : x)) : [...list, u]))

  async function sendEmail(u, kind) {
    setMessage(null)
    try {
      const d = await api(`/users/${u.id}/${kind}`, { method: 'POST' })
      setMessage({ tone: d.emailSent ? 'ok' : 'warn', text: d.emailSent ? t('users.emailSent', { email: u.email }) : t('users.emailNotSent') })
    } catch (err) {
      setMessage({ tone: 'bad', text: errorText(t, err) })
    }
  }

  return (
    <>
      <PageHeader
        title={t('users.title')}
        sub={staff ? null : t('users.subClient')}
        actions={
          <Button onClick={() => setEditing({})} disabled={readOnly}>
            {user.role === 'CLIENT' ? t('users.addMember') : t('users.add')}
          </Button>
        }
      />
      {staff && (
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Segmented
            label={t('users.col.role')}
            value={role}
            onChange={setRole}
            options={[['all', t('users.allRoles')], ...['ADMIN', 'CLIENT', 'MEMBER'].map((r) => [r, t(`roles.${r}`)])]}
          />
          <SelectField size="sm" aria-label={t('users.col.farm')} value={farmFilter} onChange={(e) => setFarmFilter(e.target.value)} className="w-56">
            <option value="all">{t('users.allFarms')}</option>
            {farms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </SelectField>
        </div>
      )}
      {message && (
        <Notice tone={message.tone} className="mb-4">
          {message.text}
        </Notice>
      )}

      {error && !data ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.length === 0 ? (
        <Empty>{user.role === 'CLIENT' ? t('users.noMembers') : t('users.none')}</Empty>
      ) : (
        <Section flush>
          <Table minWidth={820}>
            <THead>
              <Th>{t('users.col.name')}</Th>
              <Th>{t('users.col.role')}</Th>
              {staff && <Th>{t('users.col.farm')}</Th>}
              <Th>{t('users.col.state')}</Th>
              <Th>{t('users.col.lastLogin')}</Th>
              <Th end>
                <span className="sr-only">{t('common.actions')}</span>
              </Th>
            </THead>
            <tbody>
              {data.map((u) => (
                <Tr key={u.id}>
                  <Td>
                    <p className="font-semibold">
                      {u.name}
                      {u.id === user.id && <span className="ms-2 text-xs font-normal text-muted">{t('users.you')}</span>}
                    </p>
                    <p className="text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>
                      {u.email}
                    </p>
                  </Td>
                  <Td className="text-ink-2">{t(`roles.${u.role}`)}</Td>
                  {staff && <Td className="text-sm text-ink-2">{u.farm?.name ?? '—'}</Td>}
                  <Td>
                    <UserState u={u} />
                  </Td>
                  <Td className="num text-sm text-ink-2">{u.lastLoginAt ? fmt.relative(u.lastLoginAt) : t('users.never')}</Td>
                  <Td end>
                    {u.canManage && !readOnly && (
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button variant="quiet" size="sm" onClick={() => setEditing(u)}>
                          {t('common.edit')}
                        </Button>
                        {u.invitePending ? (
                          <Button variant="quiet" size="sm" onClick={() => sendEmail(u, 'resend-invite')} disabled={!u.active}>
                            {t('users.resendInvite')}
                          </Button>
                        ) : (
                          <Button variant="quiet" size="sm" onClick={() => setAction({ kind: 'password', user: u })} disabled={!u.active}>
                            {t('users.password')}
                          </Button>
                        )}
                        <Button variant="quiet" size="sm" onClick={() => setAction({ kind: 'delete', user: u })} className="text-bad hover:text-bad">
                          {t('common.delete')}
                        </Button>
                      </div>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Section>
      )}

      {editing && (
        <UserForm
          target={editing.id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={(u, emailSent) => {
            replace(u)
            setEditing(null)
            if (emailSent !== undefined) {
              setMessage(
                emailSent
                  ? { tone: 'ok', text: t('users.created', { email: u.email }) }
                  : u.invitePending
                    ? { tone: 'warn', text: t('users.createdNoEmail') }
                    : { tone: 'ok', text: t('users.createdTemp', { name: u.name }) },
              )
            }
          }}
        />
      )}
      {action?.kind === 'password' && (
        <PasswordDialog
          target={action.user}
          onClose={() => setAction(null)}
          onEmail={() => {
            sendEmail(action.user, 'send-password-reset')
            setAction(null)
          }}
          onTemporary={() => {
            setMessage({ tone: 'ok', text: t('users.tempSet', { name: action.user.name }) })
            setAction(null)
          }}
        />
      )}
      <ConfirmDialog
        open={action?.kind === 'delete'}
        onClose={() => setAction(null)}
        title={t('users.removeTitle', { name: action?.user.name })}
        body={t('users.removeBody')}
        confirmLabel={t('common.delete')}
        danger
        onConfirm={async () => {
          await api(`/users/${action.user.id}`, { method: 'DELETE' })
          setData((list) => list.filter((x) => x.id !== action.user.id))
        }}
      />
    </>
  )
}

function UserState({ u }) {
  const { t } = useI18n()
  if (!u.active) return <Badge tone="bad">{t('users.state.disabled')}</Badge>
  if (u.invitePending) return <Badge tone="warn">{t('users.state.invite')}</Badge>
  if (u.mustChangePassword) return <Badge tone="warn">{t('users.state.temp')}</Badge>
  return <span className="text-sm text-ink-2">{t('users.state.active')}</span>
}

function UserForm({ target, onClose, onSaved }) {
  const { user } = useAuth()
  const { farms, farm: shownFarm } = useFarm()
  const { t, language } = useI18n()
  const staff = isStaff(user)
  const roles = CREATABLE[user.role] ?? []
  const [form, setForm] = useState(() => ({
    name: target?.name ?? '',
    email: target?.email ?? '',
    role: target?.role ?? roles.at(-1),
    farmId: target?.farmId ?? (staff ? shownFarm?.id ?? '' : user.farmId),
    active: target?.active ?? true,
    viewDevices: target?.viewDevices ?? false,
    plotAccess: target?.plotAccess ?? [],
    canManageSubscriptions: target?.canManageSubscriptions ?? false,
    language: language,
    method: 'invite',
    temporaryPassword: '',
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const needsFarm = form.role !== 'ADMIN'
  const plots = useLoad(
    () => (form.role === 'MEMBER' && form.farmId ? api(`/farms/${form.farmId}/plots`).then((d) => d.plots) : Promise.resolve([])),
    [form.role, form.farmId],
  )

  function setAccess(plotId, key, value) {
    const existing = form.plotAccess.find((a) => a.plotId === plotId) ?? { plotId, viewReports: false, controlIrrigation: false, editPlots: false }
    const next = { ...existing, [key]: value }
    const rest = form.plotAccess.filter((a) => a.plotId !== plotId)
    const keep = PLOT_PERMS.some((k) => next[k])
    setForm({ ...form, plotAccess: keep ? [...rest, next] : rest })
  }

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body = { name: form.name.trim(), email: form.email.trim(), role: form.role }
    if (needsFarm && staff) body.farmId = form.farmId || null
    if (form.role === 'MEMBER') {
      body.viewDevices = form.viewDevices
      // Only plots of the chosen farm (access to a removed plot is dropped).
      const ids = new Set((plots.data ?? []).map((p) => p.id))
      body.plotAccess = form.plotAccess.filter((a) => ids.has(a.plotId))
    }
    if (form.role === 'ADMIN' && user.role === 'OWNER') body.canManageSubscriptions = form.canManageSubscriptions
    try {
      if (target) {
        body.active = form.active
        if (!needsFarm) delete body.farmId
        const d = await api(`/users/${target.id}`, { method: 'PATCH', body })
        onSaved(d.user)
      } else {
        body.language = form.language
        if (form.method === 'temporary') body.temporaryPassword = form.temporaryPassword
        const d = await api('/users', { method: 'POST', body })
        onSaved(d.user, d.emailSent)
      }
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
      title={target ? t('users.editTitle', { name: target.name }) : user.role === 'CLIENT' ? t('users.addMember') : t('users.add')}
      width={620}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="user-form" disabled={busy || (needsFarm && !form.farmId)}>
            {target ? t('common.save') : form.method === 'invite' ? t('users.createInvite') : t('users.create')}
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} className="grid grid-cols-2 gap-4">
        <Field label={t('users.col.name')} value={form.name} onChange={set('name')} required maxLength={100} />
        <Field label={t('login.email')} type="email" value={form.email} onChange={set('email')} required maxLength={254} dir="ltr" />
        {roles.length > 1 && (
          <SelectField label={t('users.col.role')} value={form.role} onChange={set('role')} options={roles.map((r) => [r, t(`roles.${r}`)])} />
        )}
        {staff && needsFarm && (
          <SelectField label={t('users.col.farm')} value={form.farmId ?? ''} onChange={set('farmId')} required>
            <option value="">—</option>
            {farms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </SelectField>
        )}
        {target && <Check label={t('users.activeLabel')} hint={t('users.activeHint')} checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="col-span-2" />}

        {form.role === 'ADMIN' && user.role === 'OWNER' && (
          <Check
            label={t('users.canManageSubscriptions')}
            hint={t('users.canManageSubscriptionsHint')}
            checked={form.canManageSubscriptions}
            onChange={(e) => setForm({ ...form, canManageSubscriptions: e.target.checked })}
            className="col-span-2"
          />
        )}

        {form.role === 'MEMBER' && (
          <fieldset className="col-span-2">
            <legend className="mb-2 text-sm font-semibold text-ink-2">{t('users.permissions')}</legend>
            <Check label={t('users.perm.viewDevices')} checked={form.viewDevices} onChange={(e) => setForm({ ...form, viewDevices: e.target.checked })} className="mb-3" />
            {plots.error ? (
              <LoadError error={plots.error} onRetry={plots.reload} />
            ) : !plots.data ? (
              <Loading />
            ) : plots.data.length === 0 ? (
              <Empty>{t('users.noPlots')}</Empty>
            ) : (
              <div className="rounded-md border border-line">
                <Table minWidth={460}>
                  <THead>
                    <Th>{t('runs.col.plot')}</Th>
                    {PLOT_PERMS.map((k) => (
                      <Th key={k} className="text-center">
                        {t(`users.perm.${k}`)}
                      </Th>
                    ))}
                  </THead>
                  <tbody>
                    {plots.data.map((p) => {
                      const a = form.plotAccess.find((x) => x.plotId === p.id)
                      return (
                        <Tr key={p.id}>
                          <Td className="py-1.5">{p.name}</Td>
                          {PLOT_PERMS.map((k) => (
                            <Td key={k} className="py-1.5 text-center">
                              <input
                                type="checkbox"
                                aria-label={`${p.name} — ${t(`users.perm.${k}`)}`}
                                checked={Boolean(a?.[k])}
                                onChange={(e) => setAccess(p.id, k, e.target.checked)}
                                className="h-4 w-4 accent-[var(--primary)]"
                              />
                            </Td>
                          ))}
                        </Tr>
                      )
                    })}
                  </tbody>
                </Table>
              </div>
            )}
            <p className="mt-2 text-xs text-muted">{t('users.permNote')}</p>
          </fieldset>
        )}

        {!target && (
          <fieldset className="col-span-2 flex flex-col gap-3 border-t border-line pt-4">
            <legend className="sr-only">{t('users.howToSignIn')}</legend>
            <Segmented
              label={t('users.howToSignIn')}
              value={form.method}
              onChange={(v) => setForm({ ...form, method: v })}
              options={[
                ['invite', t('users.byInvite')],
                ['temporary', t('users.byTemporary')],
              ]}
            />
            {form.method === 'invite' ? (
              <p className="text-sm text-ink-2">{t('users.inviteNote')}</p>
            ) : (
              <Field
                label={t('users.temporaryPassword')}
                hint={t('users.temporaryHint')}
                type="text"
                autoComplete="off"
                value={form.temporaryPassword}
                onChange={set('temporaryPassword')}
                required
                minLength={8}
                dir="ltr"
              />
            )}
            <SelectField
              label={t('users.language')}
              value={form.language}
              onChange={set('language')}
              options={[
                ['AR', 'العربية'],
                ['EN', 'English'],
              ]}
              className="max-w-60"
            />
          </fieldset>
        )}
        {error && (
          <Notice tone="bad" className="col-span-2">
            {errorText(t, error)}
          </Notice>
        )}
      </form>
    </Dialog>
  )
}

/** Forgotten password: a reset link by email, or a temporary password for users without email. */
function PasswordDialog({ target, onClose, onEmail, onTemporary }) {
  const { t } = useI18n()
  const [mode, setMode] = useState('email')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(e) {
    e.preventDefault()
    if (mode === 'email') return onEmail()
    setBusy(true)
    setError(null)
    try {
      await api(`/users/${target.id}/temporary-password`, { method: 'POST', body: { temporaryPassword: password } })
      onTemporary()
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
      title={t('users.passwordTitle', { name: target.name })}
      width={460}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="password-form" disabled={busy || (mode === 'temporary' && password.length < 8)}>
            {mode === 'email' ? t('users.sendLink') : t('users.setTemporary')}
          </Button>
        </>
      }
    >
      <form id="password-form" onSubmit={submit} className="flex flex-col gap-4">
        <Segmented
          label={t('users.password')}
          value={mode}
          onChange={setMode}
          options={[
            ['email', t('users.byEmailLink')],
            ['temporary', t('users.byTemporary')],
          ]}
        />
        {mode === 'email' ? (
          <p className="text-sm text-ink-2">{t('users.resetNote', { email: target.email })}</p>
        ) : (
          <>
            <Field label={t('users.temporaryPassword')} hint={t('users.temporaryHint')} type="text" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required dir="ltr" />
            <p className="text-sm text-ink-2">{t('users.temporaryNote')}</p>
          </>
        )}
        {error && <Notice tone="bad">{errorText(t, error)}</Notice>}
      </form>
    </Dialog>
  )
}
