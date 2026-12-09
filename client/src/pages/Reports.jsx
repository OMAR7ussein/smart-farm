import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useAuth } from '../context/AuthContext'
import { useFarmData } from '../context/FarmDataContext'
import { moistureHistory, waterUsageHistory } from '../data/mockData'
import { Topbar } from '../components/layout/Topbar'
import { Card, StatCard } from '../components/ui/Card'

const dayLabels = ['6d ago', '5d ago', '4d ago', '3d ago', '2d ago', 'Yesterday', 'Today']
const plotColors = ['#1E8E5A', '#4FCB8C', '#156B44', '#F2B134', '#6B7A70', '#2E6F49']

export function Reports() {
  const { currentUser } = useAuth()
  const { farms, getPlotsForUser, irrigationLog } = useFarmData()
  const farm = farms.find((f) => f.id === currentUser.farmId) ?? farms[0]
  const plots = getPlotsForUser(currentUser)
  const [range, setRange] = useState('7d')

  const moistureSeries = dayLabels.map((day, i) => {
    const row = { day }
    plots.forEach((p) => {
      row[p.name] = moistureHistory[p.id]?.[i] ?? null
    })
    return row
  })

  const totalWaterUsed = waterUsageHistory.reduce((sum, d) => sum + d.liters, 0)
  const avgMoisture = Math.round(
    plots.filter((p) => p.sensorConnected).reduce((sum, p) => sum + p.moisture, 0) /
      Math.max(plots.filter((p) => p.sensorConnected).length, 1),
  )

  return (
    <>
      <Topbar
        title="Reports & Analytics"
        subtitle={farm.name}
        actions={
          <select
            value={range}
            onChange={(e) => setRange(e.target.value)}
            className="rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm font-semibold text-ink outline-none"
          >
            <option value="7d">Last 7 days</option>
            <option value="14d">Last 14 days</option>
            <option value="30d">Last 30 days</option>
          </select>
        }
      />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-4">
        <StatCard label="Total water used" value={`${totalWaterUsed.toLocaleString()} L`} hint="Last 7 days" />
        <StatCard label="Average soil moisture" value={`${avgMoisture}%`} />
        <StatCard label="Irrigation events" value={irrigationLog.length} />
      </div>

      <Card className="p-6">
        <h2 className="mb-4 font-display text-base font-semibold text-ink">Water usage (liters / day)</h2>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={waterUsageHistory}>
            <CartesianGrid vertical={false} stroke="#E3E7E1" />
            <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#6B7A70' }} />
            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#6B7A70' }} />
            <Tooltip formatter={(value) => [`${value} L`, 'Water used']} />
            <Bar dataKey="liters" radius={[6, 6, 0, 0]} fill="#1E8E5A" />
          </BarChart>
        </ResponsiveContainer>
      </Card>

      <Card className="p-6">
        <h2 className="mb-4 font-display text-base font-semibold text-ink">Soil moisture by plot (%)</h2>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={moistureSeries}>
            <CartesianGrid vertical={false} stroke="#E3E7E1" />
            <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#6B7A70' }} />
            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#6B7A70' }} domain={[0, 70]} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {plots.map((p, i) => (
              <Line
                key={p.id}
                type="monotone"
                dataKey={p.name}
                stroke={plotColors[i % plotColors.length]}
                strokeWidth={2}
                dot={false}
                connectNulls
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-ink">Full irrigation history</h2>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="px-5 py-3 font-medium">Time</th>
              <th className="px-5 py-3 font-medium">Plot</th>
              <th className="px-5 py-3 font-medium">Mode</th>
              <th className="px-5 py-3 font-medium">Action</th>
              <th className="px-5 py-3 font-medium">By</th>
            </tr>
          </thead>
          <tbody>
            {irrigationLog.map((entry) => (
              <tr key={entry.id} className="border-b border-border last:border-0">
                <td className="px-5 py-3.5 text-muted">{entry.time}</td>
                <td className="px-5 py-3.5 font-medium text-ink">{entry.plot}</td>
                <td className="px-5 py-3.5 text-muted capitalize">{entry.mode}</td>
                <td className="px-5 py-3.5 text-ink/80">{entry.action}</td>
                <td className="px-5 py-3.5 text-muted">{entry.by}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>
    </>
  )
}
