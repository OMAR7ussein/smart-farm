import { useState } from 'react'
import clsx from 'clsx'
import { LogOut, Menu, X } from 'lucide-react'
import { NavLink, Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/auth'
import { useI18n } from '../i18n/i18n'
import { LogoMark } from '../ui/Logo'
import { SetNewPassword } from '../pages/Login'
import { FarmProvider } from './FarmProvider'
import { useFarm } from './farm'
import { NAV } from './nav'
import { PreferenceControls } from './PreferenceControls'
import { SubscriptionNotice } from './SubscriptionNotice'
import { LiveUpdates } from './LiveUpdates'

// Signed-in layout: a light sidebar on the reading-start side (right in
// Arabic), the page on the light background. Below 1024 px the sidebar is a drawer.
export function AppShell() {
  const { user, loading } = useAuth()
  const [open, setOpen] = useState(false)
  const { t } = useI18n()

  if (loading) return <div className="p-8 text-muted">{t('common.loading')}</div>
  if (!user) return <Navigate to="/login" replace />
  if (user.mustChangePassword) return <SetNewPassword />

  return (
    <FarmProvider>
      <div className="min-h-screen">
        <div className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-line bg-surface px-4 lg:hidden print:hidden">
          <button type="button" onClick={() => setOpen(true)} aria-label={t('nav.menu')} className="-ms-1 p-1 text-ink-2">
            <Menu size={20} />
          </button>
          <LogoMark size={22} />
          <span className="font-bold">{t('app.name')}</span>
        </div>
        {open && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />}
        <Sidebar open={open} onClose={() => setOpen(false)} />
        <main className="px-4 py-6 sm:px-6 lg:ps-[calc(248px+32px)] lg:pe-8 lg:py-7 print:p-0">
          <div className="mx-auto max-w-[1200px]">
            <div className="print:hidden">
              <SubscriptionNotice />
            </div>
            <Outlet />
          </div>
        </main>
        <LiveUpdates />
      </div>
    </FarmProvider>
  )
}

function Sidebar({ open, onClose }) {
  const { user, logout } = useAuth()
  const { t } = useI18n()
  const items = NAV.filter((i) => i.show(user))

  return (
    <nav
      aria-label={t('nav.menu')}
      className={clsx(
        'fixed inset-y-0 start-0 z-50 flex w-[248px] flex-col print:hidden border-e border-nav-line bg-nav text-nav-ink transition-transform duration-150',
        // Drawer below 1024 px: pushed off-screen on the start side unless open.
        !open && 'max-lg:ltr:-translate-x-full max-lg:rtl:translate-x-full',
      )}
    >
      <div className="flex h-14 items-center justify-between px-4">
        <span className="flex items-center gap-2.5">
          <LogoMark size={26} />
          <span className="text-md font-bold">{t('app.name')}</span>
        </span>
        <button type="button" onClick={onClose} aria-label={t('nav.closeMenu')} className="text-nav-muted hover:text-nav-ink lg:hidden">
          <X size={18} />
        </button>
      </div>

      <FarmPicker />

      <ul className="flex-1 overflow-y-auto px-2 py-2">
        {items.map(({ to, key, icon: Icon }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={to === '/'}
              onClick={onClose}
              className={({ isActive }) =>
                clsx(
                  'flex h-9 items-center gap-3 rounded-md px-3 text-base',
                  isActive ? 'bg-nav-active font-semibold text-nav-active-ink' : 'text-nav-muted hover:bg-surface-2 hover:text-nav-ink',
                )
              }
            >
              <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
              {t(`nav.${key}`)}
            </NavLink>
          </li>
        ))}
      </ul>

      <div className="border-t border-nav-line px-4 py-3">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{user.name}</p>
            <p className="text-xs text-nav-muted">{t(`roles.${user.role}`)}</p>
          </div>
          <button type="button" onClick={logout} title={t('nav.logout')} aria-label={t('nav.logout')} className="rounded-md p-1.5 text-nav-muted hover:bg-surface-2 hover:text-nav-ink">
            <LogOut size={16} strokeWidth={1.75} className="rtl:-scale-x-100" />
          </button>
        </div>
        <PreferenceControls />
      </div>
    </nav>
  )
}

function FarmPicker() {
  const { user } = useAuth()
  const { farms, farm, selectFarm } = useFarm()
  const { t } = useI18n()
  if (!farm) return null
  const canPick = (user.role === 'OWNER' || user.role === 'ADMIN') && farms.length > 1
  return (
    <div className="border-y border-nav-line px-4 py-2.5">
      <p className="text-xs text-nav-muted">{t('farmPicker.label')}</p>
      {canPick ? (
        <select
          value={farm.id}
          onChange={(e) => selectFarm(e.target.value)}
          className="mt-0.5 w-full rounded-sm border border-nav-line bg-nav py-0.5 text-sm font-semibold text-nav-ink"
        >
          {farms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      ) : (
        <p className="truncate text-sm font-semibold">{farm.name}</p>
      )}
    </div>
  )
}
