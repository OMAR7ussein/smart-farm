import { NavLink, useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import { Leaf, LogOut, Settings, X } from 'lucide-react'
import { navItems } from '../../nav'
import { useAuth } from '../../context/AuthContext'
import { useFarmData } from '../../context/FarmDataContext'

// Below the lg breakpoint the sidebar becomes an off-canvas drawer (hidden by
// default, slid in over the page) controlled by DashboardLayout's hamburger
// button; at lg and up it's always visible in its normal fixed position.
export function Sidebar({ mobileOpen = false, onClose }) {
  const { currentUser, hasPermission, isAdmin, isClient, logout } = useAuth()
  const { farms, getAlertsByFarm } = useFarmData()
  const navigate = useNavigate()

  function handleLogout() {
    onClose?.()
    logout()
    navigate('/login')
  }

  const visibleItems = navItems.filter((item) => {
    if (item.adminOrClientOnly && !isAdmin && !isClient) return false
    if (!item.permission) return true
    return hasPermission(item.permission)
  })

  // The Alerts nav item itself turns red while there's at least one active
  // alert — on top of the (also-red) count badge in the Topbar — and goes
  // back to its normal color the moment every alert is dismissed.
  const farmId = currentUser.farmId ?? farms[0]?.id
  const hasActiveAlerts = farmId ? getAlertsByFarm(farmId).length > 0 : false

  return (
    <nav
      aria-label="Primary"
      className={clsx(
        'fixed inset-y-0 left-0 z-50 flex w-[252px] min-w-[220px] flex-shrink-0 flex-col gap-6 overflow-y-auto bg-sidebar px-4.5 py-7 transition-transform duration-200 ease-out',
        'lg:translate-x-0',
        mobileOpen ? 'translate-x-0' : '-translate-x-full',
      )}
    >
      <div className="flex items-center justify-between px-1.5">
        <div className="flex items-center gap-2.5">
          <Leaf size={24} className="text-accent-400" aria-hidden="true" />
          <span className="font-display text-lg font-bold text-white">Smart Farm</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className="text-sidebar-muted hover:text-white lg:hidden"
        >
          <X size={20} />
        </button>
      </div>

      <div className="flex flex-col gap-0.5">
        {visibleItems.map(({ to, label, icon: Icon }) => {
          const alertStyle = to === '/alerts' && hasActiveAlerts
          return (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={onClose}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-3 rounded-[10px] px-3.5 py-2.5 text-sm font-medium transition-colors',
                  isActive
                    ? alertStyle
                      ? 'bg-danger-500 text-white'
                      : 'bg-accent-500 text-white'
                    : alertStyle
                      ? 'text-danger-500 hover:bg-white/5'
                      : 'text-sidebar-item hover:bg-white/5',
                )
              }
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </NavLink>
          )
        })}
      </div>

      <div className="mt-auto flex flex-col gap-0.5 border-t border-sidebar-border pt-3.5">
        <NavLink
          to="/settings"
          onClick={onClose}
          className={({ isActive }) =>
            clsx(
              'flex items-center gap-3 rounded-[10px] px-3.5 py-2.5 text-sm font-medium transition-colors',
              isActive ? 'bg-accent-500 text-white' : 'text-sidebar-item hover:bg-white/5',
            )
          }
        >
          <Settings size={18} aria-hidden="true" />
          Settings
        </NavLink>

        <NavLink to="/profile" onClick={onClose} className="flex items-center gap-2.5 rounded-[10px] px-3.5 py-2.5">
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-accent-500 text-[13px] font-bold text-white">
            {currentUser.avatarInitials ?? currentUser.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="flex flex-col leading-tight">
            <span className="text-[13px] font-semibold text-white">{currentUser.name}</span>
            <span className="text-[11px] text-sidebar-muted capitalize">{currentUser.role}</span>
          </div>
        </NavLink>

        <button
          type="button"
          onClick={handleLogout}
          className="flex items-center gap-3 rounded-[10px] px-3.5 py-2.5 text-left text-sm font-medium text-sidebar-item transition-colors hover:bg-white/5"
        >
          <LogOut size={18} aria-hidden="true" />
          Log out
        </button>
      </div>
    </nav>
  )
}
