import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Logo } from '../ui/Logo'
import { errorText } from '../ui/errors'
import { PreferenceControls } from '../shell/PreferenceControls'

// Demo accounts: development builds only, and only when the env flag is on.
// In a production build import.meta.env.DEV is false, so this whole
// expression (and the passwords) is removed from the bundle.
const DEMO_ACCOUNTS =
  import.meta.env.DEV && import.meta.env.VITE_SHOW_DEMO_ACCOUNTS === 'true'
    ? JSON.parse(import.meta.env.VITE_DEMO_ACCOUNTS || '[]')
    : []

export function Login() {
  const { user, login } = useAuth()
  const { t } = useI18n()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (user) return <Navigate to="/" replace />

  async function submit(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await login(email, password)
      navigate('/')
    } catch (err) {
      setError(errorText(t, err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <h1 className="text-xl font-bold">{t('login.heading')}</h1>
        <Field id="email" label={t('login.email')} type="email" autoComplete="username" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field
          id="password"
          label={t('login.password')}
          type="password"
          autoComplete="current-password"
          dir="ltr"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {error && (
          <p role="alert" className="rounded-md border border-bad/30 bg-bad-soft px-3 py-2 text-sm text-bad">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy || !email || !password} className="mt-1 h-10 w-full">
          {busy ? t('login.submitting') : t('login.submit')}
        </Button>
        <Link to="/forgot-password" className="self-start text-sm font-semibold text-primary hover:underline">
          {t('login.forgot')}
        </Link>
      </form>

      {DEMO_ACCOUNTS.length > 0 && (
        <section className="mt-8 border-t border-line pt-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold text-ink-2">{t('login.demo')}</h2>
            <span className="text-xs text-muted">{t('login.demoNote')}</span>
          </div>
          <ul className="divide-y divide-line rounded-md border border-line">
            {DEMO_ACCOUNTS.map((a) => (
              <li key={a.email}>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(a.email)
                    setPassword(a.password)
                  }}
                  className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-start hover:bg-surface-2"
                >
                  <span className="text-sm font-semibold">{t(`roles.${a.role}`)}</span>
                  <span className="text-xs text-muted" dir="ltr">
                    {a.email}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AuthLayout>
  )
}

/** Shown instead of the app while the account still has a temporary password. */
export function SetNewPassword() {
  const { changePassword, logout } = useAuth()
  const { t } = useI18n()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await changePassword(current, next)
    } catch (err) {
      setError(errorText(t, err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <h1 className="text-xl font-bold">{t('setPassword.heading')}</h1>
          <p className="mt-1 text-sm text-ink-2">{t('setPassword.note')}</p>
        </div>
        <Field id="current" label={t('setPassword.current')} type="password" autoComplete="current-password" dir="ltr" value={current} onChange={(e) => setCurrent(e.target.value)} />
        <Field id="next" label={t('setPassword.next')} hint={t('setPassword.hint')} type="password" autoComplete="new-password" dir="ltr" value={next} onChange={(e) => setNext(e.target.value)} />
        {error && <p role="alert" className="rounded-md border border-bad/30 bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}
        <Button type="submit" disabled={busy || !current || next.length < 8} className="h-10 w-full">
          {t('setPassword.submit')}
        </Button>
        <Button type="button" variant="quiet" onClick={logout}>
          {t('nav.logout')}
        </Button>
      </form>
    </AuthLayout>
  )
}

/** Form column on the page background + a deep-green panel with a field drawing (wide screens). */
export function AuthLayout({ children }) {
  const { t } = useI18n()
  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-[minmax(440px,520px)_1fr]">
      <div className="flex flex-col px-6 py-6 sm:px-12">
        <header className="flex items-center justify-between gap-4">
          <Logo name={t('app.name')} className="text-ink" />
          <PreferenceControls />
        </header>
        <main className="flex flex-1 items-center py-10">
          <div className="w-full max-w-[360px]">{children}</div>
        </main>
        <footer className="text-xs text-muted">{t('app.tagline')}</footer>
      </div>
      <aside className="relative hidden overflow-hidden bg-panel lg:block" aria-hidden="true">
        <FieldDrawing />
        <p className="absolute bottom-10 max-w-[480px] text-lg leading-8 font-semibold text-panel-ink" style={{ insetInlineStart: 48 }}>
          {t('login.side')}
        </p>
      </aside>
    </div>
  )
}

// Six plots from above, with furrow lines and a water line, in thin strokes.
function FieldDrawing() {
  const plots = [0, 1, 2, 3, 4, 5]
  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 600 700" preserveAspectRatio="xMidYMid slice">
      <g fill="none" stroke="var(--panel-muted)" strokeWidth="1" opacity="0.45">
        {plots.map((i) => {
          const x = 70 + (i % 3) * 160
          const y = 90 + Math.floor(i / 3) * 220
          return (
            <g key={i}>
              <rect x={x} y={y} width="140" height="190" rx="3" />
              {Array.from({ length: 8 }, (_, r) => (
                <line key={r} x1={x + 14} x2={x + 126} y1={y + 24 + r * 20} y2={y + 24 + r * 20} />
              ))}
            </g>
          )
        })}
      </g>
      {/* main water line feeding the plots */}
      <path d="M40 540 H560 M150 540 V490 M310 540 V490 M470 540 V490" fill="none" stroke="var(--panel-water)" strokeWidth="2" opacity="0.85" />
    </svg>
  )
}
