import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { useNavigate } from 'react-router-dom'
import { CropIcon } from '../components/ui/CropIcon'
import { useAuth } from '../context/AuthContext'
import { Topbar } from '../components/layout/Topbar'
import { StatCard, Card } from '../components/ui/Card'
import { Pill } from '../components/ui/Pill'
import { Button } from '../components/ui/Button'
import { useFarmData } from '../context/FarmDataContext'
import { waterUsageHistory } from '../data/mockData'

const severityTone = { critical: 'danger', warning: 'warning' }

export function Dashboard() {
  const { currentUser, isAdmin } = useAuth()
  const navigate = useNavigate()
  const { farms, getPlotsForUser, getAlertsByFarm, getDevicesByFarm } = useFarmData()

  const farm = farms.find((f) => f.id === currentUser.farmId) ?? farms[0]
  const plots = getPlotsForUser(currentUser)
  const alerts = getAlertsByFarm(farm.id).slice(0, 3)
  const devices = getDevicesByFarm(farm.id)
  const onlineDevices = devices.filter((d) => d.status === 'online').length
  const activePlots = plots.filter((p) => p.valveOpen).length
  const avgMoisture = Math.round(
    plots.filter((p) => p.sensorConnected).reduce((sum, p) => sum + p.moisture, 0) /
      Math.max(plots.filter((p) => p.sensorConnected).length, 1),
  )

  return (
    <>
      <Topbar
        title="Dashboard"
        subtitle={`${farm.name} — ${farm.plotCount} plots · Raspberry Pi 4 controller`}
        actions={
          <Button onClick={() => navigate('/irrigation')}>+ New Irrigation Command</Button>
        }
      />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-4">
        <StatCard label="Total Farms" value={isAdmin ? farms.length : 1} />
        <StatCard label="Cultivated Plots" value={farm.plotCount} />
        <StatCard
          label="Active Irrigation"
          value={`${activePlots} / ${farm.plotCount}`}
          valueClassName="text-accent-500"
        />
        <StatCard label="Avg. Soil Moisture" value={`${avgMoisture}%`} />
        <StatCard label="Devices Online" value={`${onlineDevices} / ${devices.length}`} />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[2fr_1fr]">
        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-ink">
              Water usage — last 7 days
            </h2>
            <Pill tone="success">↓ 8% vs last week</Pill>
          </div>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={waterUsageHistory}>
              <XAxis
                dataKey="day"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#6B7A70' }}
              />
              <Tooltip
                cursor={{ fill: 'rgba(30,142,90,0.08)' }}
                formatter={(value) => [`${value} L`, 'Water used']}
              />
              <Bar dataKey="liters" radius={[6, 6, 0, 0]} fill="#CFE8DB" />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <h2 className="mb-3 font-display text-[15px] font-semibold text-ink">Recent Alerts</h2>
            <div className="flex flex-col gap-2.5">
              {alerts.map((a) => (
                <div key={a.id} className="flex items-start gap-2.5">
                  <span
                    className={`mt-1.5 h-2 w-2 flex-shrink-0 rounded-full ${
                      a.severity === 'critical' ? 'bg-danger-500' : 'bg-warn-500'
                    }`}
                    aria-hidden="true"
                  />
                  <p className="text-[13px] text-ink/80">{a.message}</p>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 font-display text-[15px] font-semibold text-ink">
              Quick Irrigation Control
            </h2>
            <div className="flex flex-col gap-2.5">
              {plots.slice(0, 3).map((p) => (
                <div key={p.id} className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[13px] text-ink/80">
                    <CropIcon crop={p.crop} icon={p.icon} size={14} />
                    {p.name}
                  </span>
                  <Pill tone={severityTone[p.status] ?? (p.valveOpen ? 'success' : 'neutral')}>
                    {p.status === 'low' ? 'Needs water' : p.valveOpen ? 'Running' : 'Idle'}
                  </Pill>
                </div>
              ))}
              <Button variant="ghost" className="mt-1 w-full" onClick={() => navigate('/irrigation')}>
                Go to Irrigation Control
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}
