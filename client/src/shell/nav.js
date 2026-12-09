import { Activity, BarChart3, Bell, CreditCard, Cpu, Droplets, LayoutGrid, Map, Receipt, Settings, Sprout, Users } from 'lucide-react'
import { anyPlot, canManageSubscriptions, canSeeDevices, isFarmManager } from './access'

// Sidebar entries and who sees them (the server enforces the same rules).
export const NAV = [
  { to: '/', key: 'dashboard', icon: LayoutGrid, show: () => true },
  { to: '/farms', key: 'farms', icon: Map, show: isFarmManager },
  { to: '/plots', key: 'plots', icon: Sprout, show: (u) => isFarmManager(u) || (u.plotAccess ?? []).length > 0 },
  { to: '/irrigation', key: 'irrigation', icon: Droplets, show: (u) => anyPlot(u, 'controlIrrigation') },
  { to: '/devices', key: 'devices', icon: Cpu, show: canSeeDevices },
  { to: '/alerts', key: 'alerts', icon: Bell, show: () => true },
  { to: '/reports', key: 'reports', icon: BarChart3, show: (u) => anyPlot(u, 'viewReports') },
  { to: '/users', key: 'users', icon: Users, show: isFarmManager },
  { to: '/subscription', key: 'subscription', icon: Receipt, show: (u) => u.role === 'CLIENT' },
  { to: '/billing', key: 'billing', icon: CreditCard, show: canManageSubscriptions },
  { to: '/audit', key: 'audit', icon: Activity, show: isFarmManager },
  { to: '/settings', key: 'settings', icon: Settings, show: () => true },
]
