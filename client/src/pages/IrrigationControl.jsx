import { useState } from 'react'
import { Droplets, Play, Square, Timer } from 'lucide-react'
import { CropIcon } from '../components/ui/CropIcon'
import { useAuth } from '../context/AuthContext'
import { useFarmData } from '../context/FarmDataContext'
import { Topbar } from '../components/layout/Topbar'
import { Card } from '../components/ui/Card'
import { Pill } from '../components/ui/Pill'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'

const statusTone = { ok: 'success', low: 'danger', offline: 'neutral' }
const MODES = [
  { value: 'manual', label: 'Manual' },
  { value: 'automatic', label: 'Automatic' },
  { value: 'timed', label: 'Timed' },
]

export function IrrigationControl() {
  const { currentUser } = useAuth()
  const { farms, getPlotsForUser, setValve, runForDuration, setMoistureThreshold, setIrrigationMode, irrigationLog } = useFarmData()
  const farm = farms.find((f) => f.id === currentUser.farmId) ?? farms[0]
  // Only plots this user is actually allowed to control — a member who can
  // view a plot but wasn't granted controlIrrigation on it never sees it here.
  const plots = getPlotsForUser(currentUser, 'controlIrrigation')

  const [selected, setSelected] = useState([])
  const [durations, setDurations] = useState({})
  const [thresholds, setThresholds] = useState({})
  const [pending, setPending] = useState(null) // { kind, label, run }

  function toggleSelected(plotId) {
    setSelected((prev) => (prev.includes(plotId) ? prev.filter((id) => id !== plotId) : [...prev, plotId]))
  }

  function confirmAndRun(kind, label, run) {
    setPending({ kind, label, run })
  }

  function runPending() {
    pending?.run()
    setPending(null)
  }

  const selectedPlots = plots.filter((p) => selected.includes(p.id))

  return (
    <>
      <Topbar title="Irrigation Control" subtitle={`${farm.name} — manual, automatic & timed modes`} />

      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-2.5">
          <Droplets size={18} className="text-accent-500" aria-hidden="true" />
          <div>
            <p className="text-xs text-muted">Water tank level</p>
            <p className="font-display text-lg font-bold text-ink">{farm.waterTankLevel}%</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted">{selected.length} plot(s) selected</span>
          <Button
            variant="ghost"
            disabled={selected.length === 0}
            onClick={() =>
              confirmAndRun('start', 'Start irrigation for selected plots', () =>
                selectedPlots.forEach((p) => setValve(p.id, true, { mode: 'manual', by: currentUser.name })),
              )
            }
          >
            <Play size={15} /> Start selected
          </Button>
          <Button
            variant="danger"
            disabled={selected.length === 0}
            onClick={() =>
              confirmAndRun('stop', 'Stop irrigation for selected plots', () =>
                selectedPlots.forEach((p) => setValve(p.id, false, { mode: 'manual', by: currentUser.name })),
              )
            }
          >
            <Square size={15} /> Stop selected
          </Button>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {plots.map((p) => (
          <Card key={p.id} className="p-5">
            <div className="flex items-start justify-between">
              <label className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={selected.includes(p.id)}
                  onChange={() => toggleSelected(p.id)}
                  className="h-4 w-4 accent-[#1E8E5A]"
                />
                <div>
                  <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-ink">
                    <CropIcon crop={p.crop} icon={p.icon} size={15} />
                    {p.name}
                  </h3>
                  <p className="text-xs text-muted">{p.crop}</p>
                </div>
              </label>
              <Pill tone={statusTone[p.status]}>{p.valveOpen ? 'Running' : 'Idle'}</Pill>
            </div>

            <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-surface-muted p-1">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setIrrigationMode(p.id, m.value, currentUser.name)}
                  className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                    p.irrigationMode === m.value
                      ? 'bg-accent-500 text-white'
                      : 'text-muted hover:bg-white/60'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* A plot that is currently running can always be stopped by hand,
                whatever mode started it (manual, automatic or timed). */}
            {p.valveOpen && (
              <div className="mt-3">
                <Button
                  variant="danger"
                  className="w-full px-3 py-2 text-xs"
                  onClick={() =>
                    confirmAndRun('stop', `Stop irrigation on ${p.name}`, () =>
                      setValve(p.id, false, { mode: 'manual', by: currentUser.name }),
                    )
                  }
                >
                  <Square size={14} /> Stop
                </Button>
              </div>
            )}

            {p.irrigationMode === 'manual' && !p.valveOpen && (
              <div className="mt-3">
                <Button
                  className="w-full px-3 py-2 text-xs"
                  onClick={() =>
                    confirmAndRun('start', `Start manual irrigation on ${p.name}`, () =>
                      setValve(p.id, true, { mode: 'manual', by: currentUser.name }),
                    )
                  }
                >
                  <Play size={14} /> Start now
                </Button>
              </div>
            )}

            {p.irrigationMode === 'automatic' && (
              <div className="mt-3 flex items-center gap-2">
                <span className="text-xs text-muted">Auto-water below</span>
                <input
                  type="number"
                  min={5}
                  max={80}
                  value={thresholds[p.id] ?? p.moistureThreshold}
                  onChange={(e) => setThresholds({ ...thresholds, [p.id]: Number(e.target.value) })}
                  className="w-16 rounded-lg border border-border px-2 py-1 text-xs outline-none focus:border-accent-500"
                />
                <span className="text-xs text-muted">%</span>
                <Button
                  variant="ghost"
                  className="ml-auto px-3 py-1.5 text-xs"
                  onClick={() =>
                    confirmAndRun('threshold', `Set moisture threshold for ${p.name}`, () =>
                      setMoistureThreshold(p.id, thresholds[p.id] ?? p.moistureThreshold, currentUser.name),
                    )
                  }
                >
                  Save threshold
                </Button>
              </div>
            )}
            {p.irrigationMode === 'automatic' && (
              <p className="mt-2 text-[11px] text-muted">
                {p.sensorConnected
                  ? p.valveOpen
                    ? `Running automatically — moisture ${p.moisture}% is below the ${p.moistureThreshold}% threshold.`
                    : `Will start automatically once moisture drops below ${p.moistureThreshold}% (currently ${p.moisture}%).`
                  : 'Sensor offline — automatic mode is paused until it reconnects.'}
              </p>
            )}

            {p.irrigationMode === 'timed' && !p.valveOpen && (
              <div className="mt-3 flex items-center gap-2">
                <Timer size={14} className="text-muted" aria-hidden="true" />
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={durations[p.id] ?? p.durationMinutes}
                  onChange={(e) => setDurations({ ...durations, [p.id]: Number(e.target.value) })}
                  className="w-16 rounded-lg border border-border px-2 py-1 text-xs outline-none focus:border-accent-500"
                />
                <span className="text-xs text-muted">min</span>
                <Button
                  className="ml-auto px-3 py-1.5 text-xs"
                  onClick={() =>
                    confirmAndRun('duration', `Run ${p.name} for ${durations[p.id] ?? p.durationMinutes} minutes`, () =>
                      runForDuration(p.id, durations[p.id] ?? p.durationMinutes, currentUser.name),
                    )
                  }
                >
                  <Play size={14} /> Start
                </Button>
              </div>
            )}
            {p.irrigationMode === 'timed' && p.valveOpen && (
              <p className="mt-2 text-[11px] text-muted">Running — will stop automatically when its timer ends.</p>
            )}
          </Card>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-ink">Command history</h2>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="px-5 py-3 font-medium">Time</th>
              <th className="px-5 py-3 font-medium">Plot</th>
              <th className="px-5 py-3 font-medium">Action</th>
              <th className="px-5 py-3 font-medium">By</th>
            </tr>
          </thead>
          <tbody>
            {irrigationLog.slice(0, 10).map((entry) => (
              <tr key={entry.id} className="border-b border-border last:border-0">
                <td className="px-5 py-3.5 text-muted">{entry.time}</td>
                <td className="px-5 py-3.5 font-medium text-ink">{entry.plot}</td>
                <td className="px-5 py-3.5 text-ink/80">{entry.action}</td>
                <td className="px-5 py-3.5 text-muted">{entry.by}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(pending)}
        title={pending?.label}
        description="This sends a live command to the irrigation controller. Are you sure?"
        confirmLabel="Confirm"
        onCancel={() => setPending(null)}
        onConfirm={runPending}
      />
    </>
  )
}
