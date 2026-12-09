import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

// Guards a route by the same rules the Sidebar uses to decide what to show,
// so a filtered-out nav item can never be reached by typing its URL either.
export function PermissionGate({ permission, adminOrClientOnly, children }) {
  const { hasPermission, isAdmin, isClient } = useAuth()

  if (adminOrClientOnly && !isAdmin && !isClient) return <Navigate to="/" replace />
  if (permission && !hasPermission(permission)) return <Navigate to="/" replace />

  return children
}
