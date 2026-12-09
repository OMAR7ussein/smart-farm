import { createContext, useContext, useMemo, useState } from 'react'
import { useFarmData } from './FarmDataContext'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  // Accounts live in FarmDataContext now (so Admin/Client can create new
  // ones at runtime), so AuthProvider must render inside FarmDataProvider.
  const { accounts: users } = useFarmData()
  // No one is signed in until they actually log in — a real visitor should
  // always land on the login page, never get auto-signed-in as a seed account.
  const [currentUserId, setCurrentUserId] = useState(null)

  const currentUser = useMemo(
    () => users.find((u) => u.id === currentUserId) ?? null,
    [users, currentUserId],
  )

  // viewDevices is a farm-wide permission; viewReports, controlIrrigation and
  // editPlots are granted per plot now, so a member "has" one of those if
  // it's true on at least one plot they can access (used for nav/route
  // gating — pages themselves filter down to the specific plots that grant it).
  const hasPermission = (key) => {
    if (!currentUser) return false
    if (currentUser.role === 'admin' || currentUser.role === 'client') return true
    if (key === 'viewDevices') return Boolean(currentUser.permissions?.viewDevices)
    const plotAccess = currentUser.plotAccess ?? {}
    return Object.values(plotAccess).some((access) => Boolean(access?.[key]))
  }

  function logout() {
    setCurrentUserId(null)
  }

  const value = {
    currentUser,
    users,
    switchUser: setCurrentUserId,
    logout,
    isAuthenticated: Boolean(currentUser),
    hasPermission,
    isAdmin: currentUser?.role === 'admin',
    isClient: currentUser?.role === 'client',
    isMember: currentUser?.role === 'member',
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
