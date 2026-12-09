import {
  LayoutDashboard,
  Sprout,
  Grid2x2,
  Droplets,
  Cpu,
  BellRing,
  BarChart3,
  Users,
  Settings,
} from 'lucide-react'

// `permission: null` means: visible to everyone who is logged in (role
// permissions don't gate it further). Admin and Client always pass every
// permission check (see useAuth().hasPermission); only invited members are
// actually filtered by these keys.
export const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, permission: 'viewReports' },
  { to: '/farms', label: 'Farm Management', icon: Sprout, permission: 'editPlots', adminOrClientOnly: true },
  { to: '/plots', label: 'Plot Monitoring', icon: Grid2x2, permission: 'viewReports' },
  { to: '/irrigation', label: 'Irrigation Control', icon: Droplets, permission: 'controlIrrigation' },
  { to: '/devices', label: 'Devices', icon: Cpu, permission: 'viewDevices' },
  { to: '/alerts', label: 'Alerts', icon: BellRing, permission: 'viewReports' },
  { to: '/reports', label: 'Reports', icon: BarChart3, permission: 'viewReports' },
  { to: '/users', label: 'Users', icon: Users, permission: null, adminOrClientOnly: true },
]
