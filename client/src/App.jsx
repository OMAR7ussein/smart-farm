import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { FarmDataProvider } from './context/FarmDataContext'
import { DashboardLayout } from './components/layout/DashboardLayout'
import { PermissionGate } from './components/PermissionGate'
import { Login } from './pages/Login'
import { Dashboard } from './pages/Dashboard'
import { FarmManagement } from './pages/FarmManagement'
import { FarmDetails } from './pages/FarmDetails'
import { PlotMonitoring } from './pages/PlotMonitoring'
import { IrrigationControl } from './pages/IrrigationControl'
import { Devices } from './pages/Devices'
import { Alerts } from './pages/Alerts'
import { Reports } from './pages/Reports'
import { Users } from './pages/Users'
import { Settings } from './pages/Settings'
import { Profile } from './pages/Profile'

function App() {
  return (
    <FarmDataProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />

            <Route element={<DashboardLayout />}>
              <Route index path="/" element={<Dashboard />} />

              <Route
                path="/farms"
                element={
                  <PermissionGate adminOrClientOnly>
                    <FarmManagement />
                  </PermissionGate>
                }
              />
              <Route
                path="/farms/:farmId"
                element={
                  <PermissionGate adminOrClientOnly>
                    <FarmDetails />
                  </PermissionGate>
                }
              />

              <Route
                path="/plots"
                element={
                  <PermissionGate permission="viewReports">
                    <PlotMonitoring />
                  </PermissionGate>
                }
              />

              <Route
                path="/irrigation"
                element={
                  <PermissionGate permission="controlIrrigation">
                    <IrrigationControl />
                  </PermissionGate>
                }
              />

              <Route
                path="/devices"
                element={
                  <PermissionGate permission="viewDevices">
                    <Devices />
                  </PermissionGate>
                }
              />

              <Route
                path="/alerts"
                element={
                  <PermissionGate permission="viewReports">
                    <Alerts />
                  </PermissionGate>
                }
              />

              <Route
                path="/reports"
                element={
                  <PermissionGate permission="viewReports">
                    <Reports />
                  </PermissionGate>
                }
              />

              <Route
                path="/users"
                element={
                  <PermissionGate adminOrClientOnly>
                    <Users />
                  </PermissionGate>
                }
              />

              <Route path="/settings" element={<Settings />} />
              <Route path="/profile" element={<Profile />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </FarmDataProvider>
  )
}

export default App
