import { useState } from 'react'
import { Cpu, Gauge, Plus, Radio, Trash2, Waves } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useFarmData } from '../context/FarmDataContext'
import { Topbar } from '../components/layout/Topbar'
import { Card, StatCard } from '../components/ui/Card'
import { Pill } from '../components/ui/Pill'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'

const typeIcon = { controller: Cpu, adc: Radio, sensor: Gauge, actuator: Waves }
const typeLabel = { controller: 'Controller', adc: 'ADC Module', sensor: 'Sensor', actuator: 'Actuator' }
const statusTone = { online: 'success', offline: 'neutral', malfunction: 'danger' }

export function Devices() {
  const { currentUser, isAdmin } = useAuth()
  const { farms, getDevicesByFarm, addDevice, removeDevice } = useFarmData()
  const farm = farms.find((f) => f.id === currentUser.farmId) ?? farms[0]
  const devices = getDevicesByFarm(farm.id)
  // Only Admin can add or remove devices/sensors — Client and Member can view status only.
  const canManage = isAdmin

  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', type: 'sensor' })
  const [removing, setRemoving] = useState(null)

  const online = devices.filter((d) => d.status === 'online').length
  const offline = devices.filter((d) => d.status === 'offline').length
  const malfunctioning = devices.filter((d) => d.status === 'malfunction').length

  function handleAdd(e) {
    e.preventDefault()
    if (!form.name.trim()) return
    addDevice(farm.id, form)
    setForm({ name: '', type: 'sensor' })
    setAdding(false)
  }

  return (
    <>
      <Topbar
        title="Devices"
        subtitle={`${farm.name} — ${devices.length} connected devices`}
        actions={
          canManage && (
            <Button onClick={() => setAdding(true)}>
              <Plus size={16} /> Add device
            </Button>
          )
        }
      />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-4">
        <StatCard label="Online" value={online} valueClassName="text-accent-500" />
        <StatCard label="Offline" value={offline} />
        <StatCard label="Malfunctioning" value={malfunctioning} valueClassName={malfunctioning > 0 ? 'text-danger-500' : undefined} />
      </div>

      {adding && (
        <Card className="p-6">
          <h2 className="font-display text-base font-semibold text-ink">Add a new device or sensor</h2>
          <form onSubmit={handleAdd} className="mt-4 flex flex-wrap items-end gap-3">
            <div className="flex flex-1 min-w-[180px] flex-col gap-1.5">
              <label className="text-xs font-semibold text-muted">Name</label>
              <input
                required
                autoFocus
                placeholder="e.g. Soil Moisture — Plot 7"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-muted">Type</label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              >
                <option value="sensor">Sensor</option>
                <option value="actuator">Actuator (pump / valve)</option>
                <option value="controller">Controller</option>
                <option value="adc">ADC Module</option>
              </select>
            </div>
            <Button type="submit">Add</Button>
            <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="px-5 py-3 font-medium">Device</th>
              <th className="px-5 py-3 font-medium">Type</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3 font-medium">Last communication</th>
              {canManage && <th className="px-5 py-3" />}
            </tr>
          </thead>
          <tbody>
            {devices.map((d) => {
              const Icon = typeIcon[d.type] ?? Cpu
              return (
                <tr key={d.id} className="border-b border-border last:border-0">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-50 text-accent-600">
                        <Icon size={15} />
                      </div>
                      <span className="font-medium text-ink">{d.name}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-muted">{typeLabel[d.type] ?? d.type}</td>
                  <td className="px-5 py-3.5">
                    <Pill tone={statusTone[d.status] ?? 'neutral'}>{d.status}</Pill>
                  </td>
                  <td className="px-5 py-3.5 text-muted">{d.lastSeen}</td>
                  {canManage && (
                    <td className="px-5 py-3.5 text-right">
                      <button
                        aria-label={`Remove ${d.name}`}
                        onClick={() => setRemoving(d)}
                        className="text-muted hover:text-danger-500"
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.name}?`}
        description="The controller will stop reading from or sending commands to this device. This cannot be undone."
        confirmLabel="Remove device"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          removeDevice(removing.id)
          setRemoving(null)
        }}
      />
    </>
  )
}
