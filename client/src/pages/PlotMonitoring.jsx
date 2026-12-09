import { useState } from 'react'
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Droplets, WifiOff } from 'lucide-react'
import { CropIcon } from '../components/ui/CropIcon'
import { useAuth } from '../context/AuthContext'
import { useFarmData } from '../context/FarmDataContext'
import { moistureHistory } from '../data/mockData'
import { Topbar } from '../components/layout/Topbar'
import { Card } from '../components/ui/Card'
import { Pill } from '../components/ui/Pill'

const statusTone = { ok: 'success', low: 'danger', offline: 'neutral' }
const statusLabel = { ok: 'Healthy', low: 'Needs water', offline: 'Offline' }
const dayLabels = ['6d ago', '5d ago', '4d ago', '3d ago', '2d ago', 'Yesterday', 'Today']

export function PlotMonitoring() {
  const { currentUser } = useAuth()
  const { farms, getPlotsForUser, irrigationLog } = useFarmData()
  const farm = farms.find((f) => f.id === currentUser.farmId) ?? farms[0]
  const plots = getPlotsForUser(currentUser)
  const [selectedId, setSelectedId] = useState(plots[0]?.id)
  const selected = plots.find((p) => p.id === selectedId) ?? plots[0]

  const history = (moistureHistory[selected?.id] ?? []).map((value, i) => ({
    day: dayLabels[i] ?? i,
    moisture: value,
  }))
  const plotLog = irrigationLog.filter((l) => l.plot === selected?.name).slice(0, 6)

  return (
    <>
      <Topbar title="Plot Monitoring" subtitle={`${farm.name} — ${plots.length} plots`} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.1fr_1fr]">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {plots.map((p) => (
            <button
              key={p.id}
              onClick={() => setSelectedId(p.id)}
              className={`rounded-2xl border p-4 text-left transition-colors ${
                selected?.id === p.id
                  ? 'border-accent-500 bg-accent-50'
                  : 'border-border bg-surface hover:border-accent-400'
              }`}
            >
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-ink">
                  <CropIcon crop={p.crop} icon={p.icon} size={15} />
                  {p.name}
                </h3>
                <Pill tone={statusTone[p.status]}>{statusLabel[p.status]}</Pill>
              </div>
              <p className="mt-1 text-xs text-muted">{p.crop}</p>
              <div className="mt-3 flex items-center gap-2">
                {p.sensorConnected ? (
                  <>
                    <Droplets size={14} className="text-accent-500" aria-hidden="true" />
                    <span className="text-lg font-bold text-ink">{p.moisture}%</span>
                    <span className="text-xs text-muted">moisture</span>
                  </>
                ) : (
                  <>
                    <WifiOff size={14} className="text-muted" aria-hidden="true" />
                    <span className="text-xs text-muted">Sensor disconnected</span>
                  </>
                )}
              </div>
            </button>
          ))}
        </div>

        {selected && (
          <Card className="flex flex-col gap-5 p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-50 text-accent-600">
                  <CropIcon crop={selected.crop} icon={selected.icon} size={17} />
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-ink">{selected.name}</h2>
                  <p className="text-xs text-muted">{selected.crop}</p>
                </div>
              </div>
              <Pill tone={statusTone[selected.status]}>{statusLabel[selected.status]}</Pill>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-canvas p-3 text-center">
                <p className="text-xs text-muted">Moisture</p>
                <p className="mt-1 font-display text-lg font-bold text-ink">
                  {selected.sensorConnected ? `${selected.moisture}%` : '—'}
                </p>
              </div>
              <div className="rounded-xl bg-canvas p-3 text-center">
                <p className="text-xs text-muted">Threshold</p>
                <p className="mt-1 font-display text-lg font-bold text-ink">{selected.moistureThreshold}%</p>
              </div>
              <div className="rounded-xl bg-canvas p-3 text-center">
                <p className="text-xs text-muted">Valve</p>
                <p className="mt-1 font-display text-lg font-bold text-ink">
                  {selected.valveOpen ? 'Open' : 'Closed'}
                </p>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold text-muted">Moisture — last 7 days</h3>
              <ResponsiveContainer width="100%" height={140}>
                <LineChart data={history}>
                  <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#6B7A70' }} />
                  <YAxis hide domain={[0, 70]} />
                  <Tooltip formatter={(value) => [`${value}%`, 'Moisture']} />
                  <Line
                    type="monotone"
                    dataKey="moisture"
                    stroke="#1E8E5A"
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: '#1E8E5A' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold text-muted">Recent irrigation history</h3>
              <div className="flex flex-col gap-2">
                {plotLog.length === 0 && <p className="text-sm text-muted">No irrigation events yet.</p>}
                {plotLog.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between text-[13px]">
                    <span className="text-ink/80">{entry.action}</span>
                    <span className="text-muted">{entry.time}</span>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        )}
      </div>
    </>
  )
}
