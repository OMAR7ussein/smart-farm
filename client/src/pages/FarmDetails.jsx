import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Ban, Droplets, Gauge, Plus, RotateCcw, Trash2, Waves } from 'lucide-react'
import { CropIcon, ICON_OPTIONS } from '../components/ui/CropIcon'
import { useAuth } from '../context/AuthContext'
import { useFarmData } from '../context/FarmDataContext'
import { Topbar } from '../components/layout/Topbar'
import { Card, StatCard } from '../components/ui/Card'
import { Pill } from '../components/ui/Pill'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'

export function FarmDetails() {
  const { farmId } = useParams()
  const navigate = useNavigate()
  const { isAdmin } = useAuth()
  const { farms, getPlotsByFarm, getDevicesByFarm, addPlot, removePlot, updateFarm, removeFarm } = useFarmData()
  const [adding, setAdding] = useState(false)
  const [newPlot, setNewPlot] = useState({ name: '', crop: '', icon: ICON_OPTIONS[0].key })
  const [pendingDelete, setPendingDelete] = useState(null)
  const [pendingFarmDelete, setPendingFarmDelete] = useState(false)
  const [tankDraft, setTankDraft] = useState(null)

  const farm = farms.find((f) => f.id === farmId)
  const plots = farm ? getPlotsByFarm(farm.id) : []
  const devices = farm ? getDevicesByFarm(farm.id) : []

  function handleAddPlot(e) {
    e.preventDefault()
    if (!newPlot.name.trim() || !farm) return
    addPlot(farm.id, newPlot)
    setNewPlot({ name: '', crop: '', icon: ICON_OPTIONS[0].key })
    setAdding(false)
  }

  if (!farm) {
    return (
      <>
        <Topbar title="Farm not found" />
        <Card className="p-6 text-sm text-muted">
          This farm doesn't exist or may have been removed.
        </Card>
      </>
    )
  }

  const pump = devices.find((d) => d.id === 'dev-pump')
  const levelSensor = devices.find((d) => d.id === 'dev-level')
  const flowSensor = devices.find((d) => d.id === 'dev-flow')

  return (
    <>
      <Topbar
        title={farm.name}
        subtitle={farm.location}
        actions={
          <>
            {farm.active === false && <Pill tone="danger">Disabled</Pill>}
            <button
              onClick={() => navigate('/farms')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-ink hover:bg-canvas"
            >
              <ArrowLeft size={15} /> Back to farms
            </button>
          </>
        }
      />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-4">
        <StatCard label="Water Tank Level" value={`${farm.waterTankLevel}%`} />
        <StatCard label="Flow Rate" value={`${farm.flowRateLpm} L/min`} />
        <StatCard label="Plots" value={farm.plotCount} />
        <StatCard
          label="Status"
          value={farm.status === 'online' ? 'Online' : 'Offline'}
          valueClassName={farm.status === 'online' ? 'text-accent-500' : 'text-danger-500'}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-50 text-accent-600">
              <Waves size={17} />
            </div>
            <h3 className="font-display text-sm font-semibold text-ink">Shared Water Pump</h3>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-muted">Status</span>
            <Pill tone={pump?.status === 'online' ? 'success' : 'danger'}>{pump?.status ?? 'unknown'}</Pill>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-sm">
            <span className="text-muted">Last signal</span>
            <span className="text-ink">{pump?.lastSeen ?? '—'}</span>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-50 text-accent-600">
              <Gauge size={17} />
            </div>
            <h3 className="font-display text-sm font-semibold text-ink">Tank Level Sensor</h3>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-muted">Reading</span>
            <span className="font-semibold text-ink">{farm.waterTankLevel}%</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-sm">
            <span className="text-muted">Status</span>
            <Pill tone={levelSensor?.status === 'online' ? 'success' : 'danger'}>
              {levelSensor?.status ?? 'unknown'}
            </Pill>
          </div>
          {isAdmin && (
            <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
              <input
                type="number"
                min={0}
                max={100}
                placeholder={`${farm.waterTankLevel}`}
                value={tankDraft ?? ''}
                onChange={(e) => setTankDraft(e.target.value)}
                className="w-16 rounded-lg border border-border px-2 py-1 text-xs outline-none focus:border-accent-500"
              />
              <span className="text-xs text-muted">%</span>
              <Button
                variant="ghost"
                className="ml-auto px-3 py-1.5 text-xs"
                onClick={() => {
                  if (tankDraft === null || tankDraft === '') return
                  updateFarm(farm.id, { waterTankLevel: Number(tankDraft) })
                  setTankDraft(null)
                }}
              >
                Update reading
              </Button>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-50 text-accent-600">
              <Droplets size={17} />
            </div>
            <h3 className="font-display text-sm font-semibold text-ink">Flow Sensor</h3>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-muted">Flow rate</span>
            <span className="font-semibold text-ink">{farm.flowRateLpm} L/min</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-sm">
            <span className="text-muted">Status</span>
            <Pill tone={flowSensor?.status === 'online' ? 'success' : 'danger'}>
              {flowSensor?.status ?? 'unknown'}
            </Pill>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-ink">Plots overview</h2>
          {isAdmin && (
            <Button onClick={() => setAdding(true)}>
              <Plus size={16} /> Add Plot
            </Button>
          )}
        </div>

        {isAdmin && adding && (
          <form onSubmit={handleAddPlot} className="flex flex-col gap-3 border-b border-border px-5 py-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-1 min-w-[160px] flex-col gap-1.5">
                <label className="text-xs font-semibold text-muted">Plot name</label>
                <input
                  required
                  autoFocus
                  placeholder="e.g. Plot 7"
                  value={newPlot.name}
                  onChange={(e) => setNewPlot({ ...newPlot, name: e.target.value })}
                  className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
                />
              </div>
              <div className="flex flex-1 min-w-[160px] flex-col gap-1.5">
                <label className="text-xs font-semibold text-muted">Crop</label>
                <input
                  placeholder="e.g. Tomatoes"
                  value={newPlot.crop}
                  onChange={(e) => setNewPlot({ ...newPlot, crop: e.target.value })}
                  className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
                />
              </div>
              <Button type="submit">Add</Button>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-muted">Icon</label>
              <div className="flex flex-wrap gap-2">
                {ICON_OPTIONS.map(({ key, label, Icon }) => (
                  <button
                    key={key}
                    type="button"
                    title={label}
                    aria-label={label}
                    onClick={() => setNewPlot({ ...newPlot, icon: key })}
                    className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-colors ${
                      newPlot.icon === key
                        ? 'border-accent-500 bg-accent-50'
                        : 'border-border bg-surface hover:border-accent-400'
                    }`}
                  >
                    <Icon size={20} />
                  </button>
                ))}
              </div>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="px-5 py-3 font-medium">Plot</th>
              <th className="px-5 py-3 font-medium">Crop</th>
              <th className="px-5 py-3 font-medium">Moisture</th>
              <th className="px-5 py-3 font-medium">Valve</th>
              <th className="px-5 py-3 font-medium">Last watered</th>
              {isAdmin && <th className="px-5 py-3" />}
            </tr>
          </thead>
          <tbody>
            {plots.map((p) => (
              <tr key={p.id} className="border-b border-border last:border-0">
                <td className="px-5 py-3.5 font-medium text-ink">
                  <span className="flex items-center gap-1.5">
                    <CropIcon crop={p.crop} icon={p.icon} size={15} />
                    {p.name}
                  </span>
                </td>
                <td className="px-5 py-3.5 text-muted">{p.crop}</td>
                <td className="px-5 py-3.5 text-muted">
                  {p.sensorConnected ? `${p.moisture}%` : '—'}
                </td>
                <td className="px-5 py-3.5">
                  <Pill tone={p.valveOpen ? 'success' : 'neutral'}>{p.valveOpen ? 'Open' : 'Closed'}</Pill>
                </td>
                <td className="px-5 py-3.5 text-muted">{p.lastWatered}</td>
                {isAdmin && (
                  <td className="px-5 py-3.5 text-right">
                    <button
                      aria-label={`Remove ${p.name}`}
                      onClick={() => setPendingDelete(p)}
                      className="text-muted hover:text-danger-500"
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>

      {isAdmin && (
        <Card className="border-danger-50 p-5">
          <h3 className="font-display text-sm font-semibold text-ink">Danger zone</h3>
          <p className="mt-1 text-xs text-muted">
            Disabling suspends this farm for its client and members — they won't be able to use it until it's
            re-enabled. Deleting removes the farm and all its plots, devices, and alerts permanently.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button variant="ghost" onClick={() => updateFarm(farm.id, { active: farm.active === false })}>
              {farm.active === false ? <RotateCcw size={15} /> : <Ban size={15} />}
              {farm.active === false ? 'Enable farm' : 'Disable farm'}
            </Button>
            <Button variant="danger" onClick={() => setPendingFarmDelete(true)}>
              <Trash2 size={15} /> Delete farm
            </Button>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={`Remove ${pendingDelete?.name}?`}
        description="This will delete the plot and stop monitoring/irrigating it. This cannot be undone."
        confirmLabel="Remove plot"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          removePlot(pendingDelete.id)
          setPendingDelete(null)
        }}
      />

      <ConfirmDialog
        open={pendingFarmDelete}
        title={`Delete ${farm.name}?`}
        description="This permanently deletes the farm along with all its plots, devices, and alerts. This cannot be undone."
        confirmLabel="Delete farm"
        onCancel={() => setPendingFarmDelete(false)}
        onConfirm={() => {
          removeFarm(farm.id)
          setPendingFarmDelete(false)
          navigate('/farms')
        }}
      />
    </>
  )
}
