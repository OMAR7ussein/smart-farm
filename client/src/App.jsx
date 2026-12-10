import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { I18nProvider } from './i18n/I18nProvider'
import { ThemeProvider } from './theme/ThemeProvider'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/auth'
import { AppShell } from './shell/AppShell'
import { NAV } from './shell/nav'
import { Login } from './pages/Login'
import { AcceptInvite, ForgotPassword, NotFound, ResetPassword } from './pages/AccountPages'
import { Dashboard } from './pages/Dashboard'
import { Farms } from './pages/Farms'
import { Plots } from './pages/Plots'
import { Irrigation } from './pages/Irrigation'
import { Devices } from './pages/Devices'
import { Alerts } from './pages/Alerts'
import { Reports } from './pages/Reports'
import { ReportPrint } from './pages/ReportPrint'
import { Users } from './pages/Users'
import { Subscription } from './pages/Subscription'
import { Billing } from './pages/Billing'
import { IncomePrint } from './pages/IncomePrint'
import { ReceiptPrint } from './pages/ReceiptPrint'
import { canManageSubscriptions } from './shell/access'
import { Audit } from './pages/Audit'
import { Settings } from './pages/Settings'

/** A page only for users who see it in the menu (the server checks again). */
function Guard({ path, children }) {
  const { user } = useAuth()
  const entry = NAV.find((n) => n.to === path)
  return entry && !entry.show(user) ? <NotFound /> : children
}

/** Receipts: Clients (their own) and subscription managers (the server checks which). */
function ReceiptGuard({ children }) {
  const { user } = useAuth()
  return user.role === 'CLIENT' || canManageSubscriptions(user) ? children : <NotFound />
}

const PAGES = [
  ['/farms', Farms],
  ['/plots', Plots],
  ['/irrigation', Irrigation],
  ['/devices', Devices],
  ['/alerts', Alerts],
  ['/reports', Reports],
  ['/users', Users],
  ['/subscription', Subscription],
  ['/billing', Billing],
  ['/audit', Audit],
  ['/settings', Settings],
]

export default function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/accept-invite" element={<AcceptInvite />} />
              <Route element={<AppShell />}>
                <Route index element={<Dashboard />} />
                {PAGES.map(([path, Page]) => (
                  <Route
                    key={path}
                    path={path}
                    element={
                      <Guard path={path}>
                        <Page />
                      </Guard>
                    }
                  />
                ))}
                <Route
                  path="/reports/print"
                  element={
                    <Guard path="/reports">
                      <ReportPrint />
                    </Guard>
                  }
                />
                <Route
                  path="/billing/income/print"
                  element={
                    <Guard path="/billing">
                      <IncomePrint />
                    </Guard>
                  }
                />
                <Route
                  path="/receipts/:id"
                  element={
                    <ReceiptGuard>
                      <ReceiptPrint />
                    </ReceiptGuard>
                  }
                />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </I18nProvider>
    </ThemeProvider>
  )
}
