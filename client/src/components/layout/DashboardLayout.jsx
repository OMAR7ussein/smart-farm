import { useState } from 'react'
import { Ban, Leaf, Menu } from 'lucide-react'
import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useFarmData } from '../../context/FarmDataContext'
import { Sidebar } from './Sidebar'
import { ToastStack } from './ToastStack'

export function DashboardLayout() {
  const { isAuthenticated, isAdmin, currentUser, logout } = useAuth()
  const { farms } = useFarmData()
  // Below lg the sidebar is an off-canvas drawer, opened from this hamburger
  // button; at lg and up it's always visible and this bar never renders.
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  if (!isAuthenticated) return <Navigate to="/login" replace />

  // Admin manages every farm regardless of its active flag, so it isn't
  // blocked by this check — only a disabled farm's own client/members are.
  const farm = !isAdmin ? farms.find((f) => f.id === currentUser.farmId) : null
  const farmDisabled = farm && farm.active === false

  return (
    <div className="min-h-screen w-full bg-canvas font-sans text-ink">
      <div className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-surface px-4 py-3 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open menu"
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-border text-ink hover:bg-canvas"
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <div className="flex items-center gap-2">
          <Leaf size={20} className="text-accent-500" aria-hidden="true" />
          <span className="font-display text-base font-bold text-ink">Smart Farm</span>
        </div>
      </div>

      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <Sidebar mobileOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
      <ToastStack />
      <main className="min-w-0 px-4 py-6 sm:px-6 lg:px-9 lg:py-8 lg:pl-[calc(252px+2.25rem)]">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-6">
          {farmDisabled ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface p-12 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-danger-50 text-danger-500">
                <Ban size={20} />
              </div>
              <h2 className="font-display text-lg font-semibold text-ink">This farm has been disabled</h2>
              <p className="max-w-sm text-sm text-muted">
                {farm.name} was disabled by your platform admin. Monitoring and irrigation controls are
                unavailable until it's re-enabled.
              </p>
              <button
                onClick={logout}
                className="mt-1 text-sm font-semibold text-accent-600 hover:underline"
              >
                Log out
              </button>
            </div>
          ) : (
            <Outlet />
          )}
        </div>
      </main>
    </div>
  )
}
