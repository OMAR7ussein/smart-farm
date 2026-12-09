import { useState } from 'react'
import { api } from '../api/client'
import { useLoad } from '../api/useLoad'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from '../shell/FarmProvider'
import { useTheme } from '../theme/ThemeProvider'
import { Button } from '../ui/Button'
import { Check, Field, Segmented } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { LoadError, Loading, PageHeader, Section } from '../ui/Page'
import { Table, THead, Td, Th, Tr } from '../ui/Table'
import { errorText } from '../ui/errors'

// The signed-in user's own account: name, what they may do (Members),
// password, language and theme (saved on the account), and notifications.
export function Settings() {
  const { user } = useAuth()
  const { t } = useI18n()
  return (
    <>
      <PageHeader title={t('settings.title')} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Account />
          <Preferences />
          <Notifications />
        </div>
        <div className="flex flex-col gap-6">
          <ChangePassword />
          {user.role === 'MEMBER' && <MyPermissions />}
        </div>
      </div>
    </>
  )
}

function Account() {
  const { user, updateMe } = useAuth()
  const { farm } = useFarm()
  const { t } = useI18n()
  const [name, setName] = useState(user.name)
  const [state, setState] = useState(null)

  async function save(e) {
    e.preventDefault()
    setState(null)
    try {
      await updateMe({ name: name.trim() })
      setState({ ok: true })
    } catch (err) {
      setState({ error: err })
    }
  }

  return (
    <Section title={t('settings.account')}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div>
            <dt className="text-xs text-muted">{t('login.email')}</dt>
            <dd dir="ltr" style={{ textAlign: 'start' }}>{user.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('users.col.role')}</dt>
            <dd>{t(`roles.${user.role}`)}</dd>
          </div>
          {user.farmId && farm && (
            <div className="col-span-2">
              <dt className="text-xs text-muted">{t('farmPicker.label')}</dt>
              <dd>{farm.name}</dd>
            </div>
          )}
        </dl>
        <Field label={t('settings.name')} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        {state?.error && <Notice tone="bad">{errorText(t, state.error)}</Notice>}
        <div className="flex items-center justify-end gap-3">
          {state?.ok && <span className="text-sm text-ok">{t('common.saved')}</span>}
          <Button type="submit" variant="secondary" disabled={!name.trim() || name.trim() === user.name}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Section>
  )
}

function Preferences() {
  const { savePreference } = useAuth()
  const { t, language } = useI18n()
  const { preference } = useTheme()
  return (
    <Section title={t('settings.display')}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-ink-2">{t('common.language')}</span>
          <Segmented
            label={t('common.language')}
            value={language}
            onChange={(v) => savePreference({ language: v })}
            options={[
              ['AR', 'العربية'],
              ['EN', 'English'],
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-ink-2">{t('common.theme')}</span>
          <Segmented label={t('common.theme')} value={preference} onChange={(v) => savePreference({ theme: v })} options={['LIGHT', 'DARK', 'SYSTEM'].map((v) => [v, t(`common.themes.${v}`)])} />
        </div>
        <p className="text-xs text-muted">{t('settings.displayNote')}</p>
      </div>
    </Section>
  )
}

function Notifications() {
  const { user, updateMe } = useAuth()
  const { t } = useI18n()
  const prefs = user.notificationPrefs ?? {}
  const [error, setError] = useState(null)

  async function toggle(key, value) {
    setError(null)
    try {
      await updateMe({ notificationPrefs: { [key]: value } })
    } catch (err) {
      setError(err)
    }
  }

  return (
    <Section title={t('settings.notifications')}>
      <div className="flex flex-col gap-3">
        <Check label={t('settings.notify.inApp')} hint={t('settings.notify.inAppHint')} checked={prefs.inApp !== false} onChange={(e) => toggle('inApp', e.target.checked)} />
        <Check label={t('settings.notify.email')} hint={t('settings.notify.emailHint')} checked={prefs.email !== false} onChange={(e) => toggle('email', e.target.checked)} />
        <Check label={t('settings.notify.weekly')} hint={t('settings.notify.weeklyHint')} checked={Boolean(prefs.weeklyReport)} onChange={(e) => toggle('weeklyReport', e.target.checked)} />
        {error && <Notice tone="bad">{errorText(t, error)}</Notice>}
      </div>
    </Section>
  )
}

function ChangePassword() {
  const { changePassword } = useAuth()
  const { t } = useI18n()
  const [form, setForm] = useState({ current: '', next: '', again: '' })
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const mismatch = form.again && form.again !== form.next

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setState(null)
    try {
      await changePassword(form.current, form.next)
      setForm({ current: '', next: '', again: '' })
      setState({ ok: true })
    } catch (err) {
      setState({ error: err })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title={t('settings.password')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t('settings.currentPassword')} type="password" autoComplete="current-password" value={form.current} onChange={set('current')} required />
        <Field label={t('setPassword.next')} hint={t('setPassword.hint')} type="password" autoComplete="new-password" value={form.next} onChange={set('next')} minLength={8} required />
        <Field
          label={t('settings.again')}
          type="password"
          autoComplete="new-password"
          value={form.again}
          onChange={set('again')}
          error={mismatch ? t('settings.mismatch') : null}
          required
        />
        <p className="text-xs text-muted">{t('settings.passwordNote')}</p>
        {state?.error && <Notice tone="bad">{errorText(t, state.error)}</Notice>}
        {state?.ok && <Notice tone="ok">{t('settings.passwordChanged')}</Notice>}
        <div className="flex justify-end">
          <Button type="submit" disabled={busy || form.next.length < 8 || form.next !== form.again}>
            {t('settings.changePassword')}
          </Button>
        </div>
      </form>
    </Section>
  )
}

/** A Member's own permissions: farm-wide device access and per-plot rights (from plotAccess). */
function MyPermissions() {
  const { user } = useAuth()
  const { farm } = useFarm()
  const { t } = useI18n()
  const plots = useLoad(() => (farm ? api(`/farms/${farm.id}/plots`).then((d) => d.plots) : Promise.resolve([])), [farm?.id])
  const yes = <span className="font-semibold text-ok">{t('common.yes')}</span>
  const no = <span className="text-muted">{t('common.no')}</span>

  return (
    <Section title={t('settings.myPermissions')} flush>
      <p className="px-4 py-2.5 text-sm">
        {t('users.perm.viewDevices')}: {user.viewDevices ? yes : no}
      </p>
      {plots.error ? (
        <div className="p-4">
          <LoadError error={plots.error} onRetry={plots.reload} />
        </div>
      ) : !plots.data ? (
        <div className="p-4">
          <Loading />
        </div>
      ) : (
        <Table minWidth={420}>
          <THead>
            <Th>{t('runs.col.plot')}</Th>
            {['viewReports', 'controlIrrigation', 'editPlots'].map((k) => (
              <Th key={k} className="text-center">
                {t(`users.perm.${k}`)}
              </Th>
            ))}
          </THead>
          <tbody>
            {plots.data.map((p) => (
              <Tr key={p.id}>
                <Td>{p.name}</Td>
                {['viewReports', 'controlIrrigation', 'editPlots'].map((k) => (
                  <Td key={k} className="text-center">
                    {p.permissions[k] ? yes : no}
                  </Td>
                ))}
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </Section>
  )
}
