import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Pencil, ArrowRight } from 'lucide-react'
import { CropIcon } from '../components/ui/CropIcon'
import { useAuth } from '../context/AuthContext'
import { useFarmData } from '../context/FarmDataContext'
import { Topbar } from '../components/layout/Topbar'
import { Card } from '../components/ui/Card'
import { Pill } from '../components/ui/Pill'
import { Button } from '../components/ui/Button'

export function FarmManagement() {
  const { currentUser, isAdmin } = useAuth()
  const { farms, addFarm, getPlotsByFarm, updatePlot } = useFarmData()
  const navigate = useNavigate()

  if (isAdmin) return <AdminFarmList farms={farms} addFarm={addFarm} />

  const farm = farms.find((f) => f.id === currentUser.farmId) ?? farms[0]
  return (
    <ClientFarmManager
      farm={farm}
      plots={getPlotsByFarm(farm.id)}
      updatePlot={updatePlot}
      navigate={navigate}
    />
  )
}

function AdminFarmList({ farms, addFarm }) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', location: '', clientId: '' })
  const navigate = useNavigate()

  function handleCreate(e) {
    e.preventDefault()
    if (!form.name.trim()) return
    addFarm(form)
    setForm({ name: '', location: '', clientId: '' })
    setOpen(false)
  }

  return (
    <>
      <Topbar
        title="Farm Management"
        subtitle="All client farms onboarded to the platform"
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus size={16} /> Onboard New Client
          </Button>
        }
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="px-5 py-3 font-medium">Farm</th>
              <th className="px-5 py-3 font-medium">Location</th>
              <th className="px-5 py-3 font-medium">Plots</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3" />
            </tr>
          </thead>
          <tbody>
            {farms.map((f) => (
              <tr key={f.id} className="border-b border-border last:border-0">
                <td className="px-5 py-3.5 font-medium text-ink">{f.name}</td>
                <td className="px-5 py-3.5 text-muted">{f.location}</td>
                <td className="px-5 py-3.5 text-muted">{f.plotCount}</td>
                <td className="px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <Pill tone={f.status === 'online' ? 'success' : 'neutral'}>{f.status}</Pill>
                    {f.active === false && <Pill tone="danger">Disabled</Pill>}
                  </div>
                </td>
                <td className="px-5 py-3.5 text-right">
                  <button
                    onClick={() => navigate(`/farms/${f.id}`)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-accent-600 hover:underline"
                  >
                    View details <ArrowRight size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-xl"
          >
            <h3 className="font-display text-lg font-semibold text-ink">Onboard a new client</h3>
            <div className="mt-4 flex flex-col gap-3">
              <input
                required
                placeholder="Farm name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
              <input
                placeholder="Location"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
              <input
                placeholder="Client email"
                value={form.clientId}
                onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Create farm</Button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}

function ClientFarmManager({ farm, plots, updatePlot, navigate }) {
  const [editingId, setEditingId] = useState(null)
  const [draft, setDraft] = useState({ name: '', crop: '' })

  function startEdit(plot) {
    setEditingId(plot.id)
    setDraft({ name: plot.name, crop: plot.crop })
  }

  function saveEdit(plotId) {
    updatePlot(plotId, draft)
    setEditingId(null)
  }

  return (
    <>
      <Topbar title="Farm Management" subtitle={`${farm.name} — ${farm.location}`} />

      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-ink">{farm.name}</h2>
            <p className="mt-1 text-sm text-muted">{farm.location}</p>
          </div>
          <div className="flex items-center gap-2">
            <Pill tone={farm.status === 'online' ? 'success' : 'neutral'}>{farm.status}</Pill>
            {farm.active === false && <Pill tone="danger">Disabled</Pill>}
          </div>
        </div>
        <button
          onClick={() => navigate(`/farms/${farm.id}`)}
          className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-accent-600 hover:underline"
        >
          View farm details (water tank & flow) <ArrowRight size={13} />
        </button>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-ink">Plots ({plots.length})</h2>
          <p className="text-xs text-muted">New plots are added by your platform admin.</p>
        </div>

        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="px-5 py-3 font-medium">Plot</th>
              <th className="px-5 py-3 font-medium">Crop</th>
              <th className="px-5 py-3 font-medium">Moisture threshold</th>
              <th className="px-5 py-3 font-medium">Irrigation</th>
              <th className="px-5 py-3" />
            </tr>
          </thead>
          <tbody>
            {plots.map((p) => (
              <tr key={p.id} className="border-b border-border last:border-0">
                {editingId === p.id ? (
                  <>
                    <td className="px-5 py-3">
                      <input
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        className="w-full rounded-lg border border-border px-2.5 py-1.5 text-sm outline-none focus:border-accent-500"
                      />
                    </td>
                    <td className="px-5 py-3">
                      <input
                        value={draft.crop}
                        onChange={(e) => setDraft({ ...draft, crop: e.target.value })}
                        className="w-full rounded-lg border border-border px-2.5 py-1.5 text-sm outline-none focus:border-accent-500"
                      />
                    </td>
                    <td className="px-5 py-3 text-muted">{p.moistureThreshold}%</td>
                    <td className="px-5 py-3">
                      <Pill tone={p.valveOpen ? 'success' : 'neutral'}>{p.valveOpen ? 'Running' : 'Idle'}</Pill>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Button className="px-3 py-1.5 text-xs" onClick={() => saveEdit(p.id)}>
                        Save
                      </Button>
                    </td>
                  </>
                ) : (
                  <>
                    <td className="px-5 py-3.5 font-medium text-ink">
                      <span className="flex items-center gap-1.5">
                        <CropIcon crop={p.crop} icon={p.icon} size={15} />
                        {p.name}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-muted">{p.crop}</td>
                    <td className="px-5 py-3.5 text-muted">{p.moistureThreshold}%</td>
                    <td className="px-5 py-3.5">
                      <Pill tone={p.valveOpen ? 'success' : 'neutral'}>{p.valveOpen ? 'Running' : 'Idle'}</Pill>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex justify-end gap-3">
                        <button aria-label={`Edit ${p.name}`} onClick={() => startEdit(p)} className="text-muted hover:text-ink">
                          <Pencil size={15} />
                        </button>
                      </div>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>
    </>
  )
}
