import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { errorText } from '../ui/errors'
import { AuthLayout } from './Login'

// Pages reached from emails or the login page, without being signed in:
// forgot password, choose a new password (reset link), accept an invite.

function BackToLogin() {
  const { t } = useI18n()
  return (
    <Link to="/login" className="self-start text-sm font-semibold text-primary hover:underline">
      {t('account.backToLogin')}
    </Link>
  )
}

export function ForgotPassword() {
  const { t } = useI18n()
  const [email, setEmail] = useState('')
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setState(null)
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email: email.trim() }, retry: false })
      setState({ sent: true })
    } catch (err) {
      setState({ error: err })
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <h1 className="text-xl font-bold">{t('account.forgotTitle')}</h1>
          <p className="mt-1 text-sm text-ink-2">{t('account.forgotNote')}</p>
        </div>
        {state?.sent ? (
          <Notice tone="ok">{t('account.forgotSent')}</Notice>
        ) : (
          <>
            <Field label={t('login.email')} type="email" autoComplete="username" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required />
            {state?.error && <Notice tone="bad">{errorText(t, state.error)}</Notice>}
            <Button type="submit" disabled={busy || !email} className="h-10 w-full">
              {t('account.sendLink')}
            </Button>
          </>
        )}
        <BackToLogin />
      </form>
    </AuthLayout>
  )
}

function NewPasswordFields({ password, setPassword, again, setAgain }) {
  const { t } = useI18n()
  return (
    <>
      <Field label={t('setPassword.next')} hint={t('setPassword.hint')} type="password" autoComplete="new-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
      <Field
        label={t('settings.again')}
        type="password"
        autoComplete="new-password"
        dir="ltr"
        value={again}
        onChange={(e) => setAgain(e.target.value)}
        error={again && again !== password ? t('settings.mismatch') : null}
        required
      />
    </>
  )
}

export function ResetPassword() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setState(null)
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, password }, retry: false })
      setState({ done: true })
    } catch (err) {
      setState({ error: err })
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <h1 className="text-xl font-bold">{t('account.resetTitle')}</h1>
        {!token ? (
          <Notice tone="bad">{t('errors.TOKEN_INVALID_OR_EXPIRED')}</Notice>
        ) : state?.done ? (
          <Notice tone="ok">{t('account.resetDone')}</Notice>
        ) : (
          <>
            <NewPasswordFields password={password} setPassword={setPassword} again={again} setAgain={setAgain} />
            {state?.error && <Notice tone="bad">{errorText(t, state.error)}</Notice>}
            <Button type="submit" disabled={busy || password.length < 8 || password !== again} className="h-10 w-full">
              {t('account.savePassword')}
            </Button>
          </>
        )}
        <BackToLogin />
      </form>
    </AuthLayout>
  )
}

export function AcceptInvite() {
  const { t, setLanguage } = useI18n()
  const { startSession } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [invite, setInvite] = useState(null)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!token) return
    api('/auth/invite/check', { method: 'POST', body: { token }, retry: false })
      .then((d) => {
        setInvite(d)
        setLanguage(d.language)
      })
      .catch((err) => setInvite({ error: err }))
  }, [token, setLanguage])

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const data = await api('/auth/accept-invite', { method: 'POST', body: { token, password }, retry: false })
      startSession(data)
      navigate('/', { replace: true })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const invalid = !token || invite?.error
  return (
    <AuthLayout>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <h1 className="text-xl font-bold">{t('account.inviteTitle')}</h1>
        {invalid ? (
          <>
            <Notice tone="bad">{t('account.inviteInvalid')}</Notice>
            <BackToLogin />
          </>
        ) : !invite ? (
          <p className="text-muted">{t('common.loading')}</p>
        ) : (
          <>
            <p className="text-sm text-ink-2">
              {t('account.inviteFor', { name: invite.name })}{' '}
              <span dir="ltr" className="font-semibold">
                {invite.email}
              </span>
            </p>
            <NewPasswordFields password={password} setPassword={setPassword} again={again} setAgain={setAgain} />
            {error && <Notice tone="bad">{errorText(t, error)}</Notice>}
            <Button type="submit" disabled={busy || password.length < 8 || password !== again} className="h-10 w-full">
              {t('account.startUsing')}
            </Button>
          </>
        )}
      </form>
    </AuthLayout>
  )
}

export function NotFound() {
  const { t } = useI18n()
  return (
    <div className="py-10">
      <p className="num text-sm font-semibold text-muted">404</p>
      <h1 className="mt-1 text-xl font-bold">{t('notFound.title')}</h1>
      <p className="mt-1 text-ink-2">{t('notFound.body')}</p>
      <Link to="/" className="mt-4 inline-block font-semibold text-primary hover:underline">
        {t('notFound.home')}
      </Link>
    </div>
  )
}
