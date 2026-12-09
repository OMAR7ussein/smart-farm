import { useState } from 'react'
import { Ban, Pencil, Plus, RotateCcw, Trash2, UserPlus } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useFarmData } from '../context/FarmDataContext'
import { PERMISSIONS } from '../data/mockData'
import { Topbar } from '../components/layout/Topbar'
import { Card } from '../components/ui/Card'
import { Pill } from '../components/ui/Pill'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'

// viewDevices is the only farm-wide permission; viewReports, controlIrrigation
// and editPlots are granted per plot (see PlotAccessPicker below), so one
// member can have full control on one plot and view-only on another.
const globalPermissionKeys = ['viewDevices']
const plotPermissionKeys = ['viewReports', 'controlIrrigation', 'editPlots']
const emptyPermissions = globalPermissionKeys.reduce((acc, k) => ({ ...acc, [k]: false }), {})
const defaultPlotPermissions = { viewReports: true, controlIrrigation: false, editPlots: false }
const roleLabel = { admin: 'Admin', client: 'Client', member: 'Member' }
const roleTone = { admin: 'warning', client: 'success', member: 'neutral' }
// Only a strictly higher role can disable or delete an account — Admin can
// act on Client/Member, Client can act on Member, nobody can act on a peer
// or higher role (and never on their own account).
const roleRank = { admin: 3, client: 2, member: 1 }
function canManage(actorRole, targetRole) {
  return roleRank[actorRole] > roleRank[targetRole]
}

// Grants or revokes a plot entirely (with sensible permission defaults on
// grant); toggling one specific permission within an already-granted plot
// is a separate helper below.
function withPlotToggled(plotAccess, plotId) {
  if (plotAccess[plotId]) {
    const next = { ...plotAccess }
    delete next[plotId]
    return next
  }
  return { ...plotAccess, [plotId]: { ...defaultPlotPermissions } }
}
function withPlotPermissionToggled(plotAccess, plotId, key) {
  const access = plotAccess[plotId]
  if (!access) return plotAccess
  return { ...plotAccess, [plotId]: { ...access, [key]: !access[key] } }
}

const emptyForm = {
  name: '',
  email: '',
  password: '',
  role: 'client',
  farmId: '',
  permissions: emptyPermissions,
  plotAccess: {},
}

export function Users() {
  const { currentUser, isAdmin } = useAuth()
  return isAdmin ? <AdminAccountsView currentUser={currentUser} /> : <ClientMembersView currentUser={currentUser} />
}

// Shared "which plots can this member see/control, and with what
// permissions on each" picker, used by both the Admin and Client account
// forms (and the inline member-row editor). Granting a plot shows its own
// three checkboxes — a member can be full-control on one plot and view-only
// on another, each plot's permissions are completely independent.
function PlotAccessPicker({ plots, plotAccess, onTogglePlot, onTogglePermission }) {
  if (plots.length === 0) {
    return <p className="text-xs text-muted">Select a farm to choose which plots this member can access.</p>
  }
  return (
    <div className="flex flex-col gap-2">
      {plots.map((p) => {
        const access = plotAccess[p.id]
        const granted = Boolean(access)
        return (
          <div key={p.id} className="rounded-xl border border-border px-3.5 py-2.5">
            <label className="flex items-center gap-2.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={granted}
                onChange={() => onTogglePlot(p.id)}
                className="h-4 w-4 accent-[#1E8E5A]"
              />
              {p.name} <span className="text-xs text-muted">({p.crop})</span>
            </label>
            {granted && (
              <div className="mt-2 ml-6.5 flex flex-wrap gap-3">
                {plotPermissionKeys.map((key) => (
                  <label key={key} className="flex items-center gap-1.5 text-xs text-muted">
                    <input
                      type="checkbox"
                      checked={Boolean(access[key])}
                      onChange={() => onTogglePermission(p.id, key)}
                      className="h-3.5 w-3.5 accent-[#1E8E5A]"
                    />
                    {PERMISSIONS[key]}
                  </label>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function AdminAccountsView({ currentUser }) {
  const { farms, accounts, plots, getPlotsByFarm, createAccount, updateAccount, removeAccount } = useFarmData()
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [editing, setEditing] = useState(null) // account being edited, or null
  const [editForm, setEditForm] = useState(emptyForm)
  const [removing, setRemoving] = useState(null)

  function togglePerm(key) {
    setForm({ ...form, permissions: { ...form.permissions, [key]: !form.permissions[key] } })
  }
  function togglePlot(plotId) {
    setForm({ ...form, plotAccess: withPlotToggled(form.plotAccess, plotId) })
  }
  function togglePlotPermission(plotId, key) {
    setForm({ ...form, plotAccess: withPlotPermissionToggled(form.plotAccess, plotId, key) })
  }

  function toggleEditPerm(key) {
    setEditForm({ ...editForm, permissions: { ...editForm.permissions, [key]: !editForm.permissions[key] } })
  }
  function toggleEditPlot(plotId) {
    setEditForm({ ...editForm, plotAccess: withPlotToggled(editForm.plotAccess, plotId) })
  }
  function toggleEditPlotPermission(plotId, key) {
    setEditForm({ ...editForm, plotAccess: withPlotPermissionToggled(editForm.plotAccess, plotId, key) })
  }

  function handleCreate(e) {
    e.preventDefault()
    if (!form.name.trim() || !form.email.trim() || !form.password.trim()) return
    if (form.role !== 'admin' && !form.farmId) return
    createAccount({
      name: form.name,
      email: form.email,
      password: form.password,
      role: form.role,
      farmId: form.role === 'admin' ? undefined : form.farmId,
      permissions: form.role === 'member' ? form.permissions : undefined,
      plotAccess: form.role === 'member' ? form.plotAccess : undefined,
    })
    setForm(emptyForm)
    setAdding(false)
  }

  function startEdit(account) {
    setEditing(account)
    setEditForm({
      name: account.name,
      email: account.email,
      password: '',
      role: account.role,
      farmId: account.farmId ?? '',
      permissions: account.permissions ?? emptyPermissions,
      plotAccess: account.plotAccess ?? {},
    })
  }

  function handleSaveEdit(e) {
    e.preventDefault()
    if (!editing) return
    if (!editForm.name.trim() || !editForm.email.trim()) return
    if (editForm.role !== 'admin' && !editForm.farmId) return
    updateAccount(editing.id, {
      name: editForm.name,
      email: editForm.email,
      role: editForm.role,
      farmId: editForm.role === 'admin' ? undefined : editForm.farmId,
      permissions: editForm.role === 'member' ? editForm.permissions : undefined,
      plotAccess: editForm.role === 'member' ? editForm.plotAccess : undefined,
      ...(editForm.password.trim() ? { password: editForm.password } : {}),
    })
    setEditing(null)
  }

  function farmName(farmId) {
    return farms.find((f) => f.id === farmId)?.name ?? '—'
  }

  return (
    <>
      <Topbar
        title="Users"
        subtitle="Create and manage every account on the platform, for any farm"
        actions={
          <Button onClick={() => setAdding(true)}>
            <UserPlus size={16} /> Create account
          </Button>
        }
      />

      {adding && (
        <Card className="p-6">
          <h2 className="font-display text-base font-semibold text-ink">Create a new account</h2>
          <form onSubmit={handleCreate} className="mt-4 flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                required
                placeholder="Full name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
              <input
                required
                type="email"
                placeholder="Email address"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
              <input
                required
                type="text"
                placeholder="Set a password for this account"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-muted">Account type</label>
                <select
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value, farmId: '', plotAccess: {} })}
                  className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
                >
                  <option value="admin">Admin — platform-wide access</option>
                  <option value="client">Client — owns a farm, full control</option>
                  <option value="member">Member — invited to a farm with specific permissions</option>
                </select>
              </div>

              {form.role !== 'admin' && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-muted">Farm</label>
                  <select
                    required
                    value={form.farmId}
                    onChange={(e) => setForm({ ...form, farmId: e.target.value, plotAccess: {} })}
                    className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
                  >
                    <option value="" disabled>
                      Select a farm…
                    </option>
                    {farms.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {form.role === 'member' && (
              <>
                <div>
                  <p className="mb-2 text-xs font-semibold text-muted">Farm-wide permissions</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {globalPermissionKeys.map((key) => (
                      <label key={key} className="flex items-center gap-2.5 rounded-xl border border-border px-3.5 py-2.5 text-sm text-ink">
                        <input
                          type="checkbox"
                          checked={form.permissions[key]}
                          onChange={() => togglePerm(key)}
                          className="h-4 w-4 accent-[#1E8E5A]"
                        />
                        {PERMISSIONS[key]}
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold text-muted">
                    Plot access — grant each plot its own permissions
                  </p>
                  <PlotAccessPicker
                    plots={form.farmId ? getPlotsByFarm(form.farmId) : []}
                    plotAccess={form.plotAccess}
                    onTogglePlot={togglePlot}
                    onTogglePermission={togglePlotPermission}
                  />
                </div>
              </>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button type="submit">
                <Plus size={15} /> Create account
              </Button>
            </div>
          </form>
        </Card>
      )}

      {editing && (
        <Card className="p-6">
          <h2 className="font-display text-base font-semibold text-ink">Edit {editing.name}</h2>
          <form onSubmit={handleSaveEdit} className="mt-4 flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                required
                placeholder="Full name"
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
              <input
                required
                type="email"
                placeholder="Email address"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
              <input
                type="text"
                placeholder="New password (leave blank to keep current)"
                value={editForm.password}
                onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-muted">Account type</label>
                <select
                  value={editForm.role}
                  onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                  className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
                >
                  <option value="admin">Admin — platform-wide access</option>
                  <option value="client">Client — owns a farm, full control</option>
                  <option value="member">Member — invited to a farm with specific permissions</option>
                </select>
              </div>

              {editForm.role !== 'admin' && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-muted">Farm</label>
                  <select
                    required
                    value={editForm.farmId}
                    onChange={(e) => setEditForm({ ...editForm, farmId: e.target.value })}
                    className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
                  >
                    <option value="" disabled>
                      Select a farm…
                    </option>
                    {farms.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {editForm.role === 'member' && (
              <>
                <div>
                  <p className="mb-2 text-xs font-semibold text-muted">Farm-wide permissions</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {globalPermissionKeys.map((key) => (
                      <label key={key} className="flex items-center gap-2.5 rounded-xl border border-border px-3.5 py-2.5 text-sm text-ink">
                        <input
                          type="checkbox"
                          checked={editForm.permissions[key]}
                          onChange={() => toggleEditPerm(key)}
                          className="h-4 w-4 accent-[#1E8E5A]"
                        />
                        {PERMISSIONS[key]}
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold text-muted">
                    Plot access — grant each plot its own permissions
                  </p>
                  <PlotAccessPicker
                    plots={editForm.farmId ? getPlotsByFarm(editForm.farmId) : []}
                    plotAccess={editForm.plotAccess}
                    onTogglePlot={toggleEditPlot}
                    onTogglePermission={toggleEditPlotPermission}
                  />
                </div>
              </>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit">Save changes</Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-ink">Farms</h2>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="px-5 py-3 font-medium">Farm</th>
              <th className="px-5 py-3 font-medium">Client</th>
              <th className="px-5 py-3 font-medium">Plots</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3 font-medium">Onboarded</th>
            </tr>
          </thead>
          <tbody>
            {farms.map((f) => {
              const client = accounts.find((a) => a.id === f.clientId)
              return (
                <tr key={f.id} className="border-b border-border last:border-0">
                  <td className="px-5 py-3.5 font-medium text-ink">{f.name}</td>
                  <td className="px-5 py-3.5 text-muted">
                    {client ? `${client.name} (${client.email})` : f.clientId || '—'}
                  </td>
                  <td className="px-5 py-3.5 text-muted">{f.plotCount}</td>
                  <td className="px-5 py-3.5">
                    <Pill tone={f.status === 'online' ? 'success' : 'neutral'}>{f.status}</Pill>
                  </td>
                  <td className="px-5 py-3.5 text-muted">{f.createdAt}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-ink">All accounts ({accounts.length})</h2>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="px-5 py-3 font-medium">Name</th>
              <th className="px-5 py-3 font-medium">Email</th>
              <th className="px-5 py-3 font-medium">Type</th>
              <th className="px-5 py-3 font-medium">Farm</th>
              <th className="px-5 py-3" />
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => {
              const disabled = a.active === false
              const manageable = canManage(currentUser.role, a.role)
              return (
                <tr key={a.id} className="border-b border-border last:border-0">
                  <td className="px-5 py-3.5 font-medium text-ink">{a.name}</td>
                  <td className="px-5 py-3.5 text-muted">{a.email}</td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <Pill tone={roleTone[a.role]}>{roleLabel[a.role]}</Pill>
                      {disabled && <Pill tone="danger">Disabled</Pill>}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-muted">{a.farmId ? farmName(a.farmId) : '—'}</td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="flex justify-end gap-3">
                      <button
                        aria-label={`Edit ${a.name}`}
                        onClick={() => startEdit(a)}
                        className="text-muted hover:text-ink"
                      >
                        <Pencil size={15} />
                      </button>
                      {manageable && (
                        <button
                          aria-label={disabled ? `Enable ${a.name}` : `Disable ${a.name}`}
                          onClick={() => updateAccount(a.id, { active: disabled })}
                          className="text-muted hover:text-ink"
                        >
                          {disabled ? <RotateCcw size={15} /> : <Ban size={15} />}
                        </button>
                      )}
                      {manageable && (
                        <button
                          aria-label={`Remove ${a.name}`}
                          onClick={() => setRemoving(a)}
                          className="text-muted hover:text-danger-500"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </td>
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
        description="This permanently deletes the account and revokes its access."
        confirmLabel="Remove account"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          removeAccount(removing.id)
          setRemoving(null)
        }}
      />
    </>
  )
}

function ClientMembersView({ currentUser }) {
  const { getMembersByFarm, getPlotsByFarm, inviteMember, updateAccount, updateMemberPermissions, removeMember } =
    useFarmData()
  const members = getMembersByFarm(currentUser.farmId)
  const farmPlots = getPlotsByFarm(currentUser.farmId)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '', permissions: emptyPermissions, plotAccess: {} })
  const [removing, setRemoving] = useState(null)

  function togglePerm(key) {
    setForm({ ...form, permissions: { ...form.permissions, [key]: !form.permissions[key] } })
  }
  function togglePlot(plotId) {
    setForm({ ...form, plotAccess: withPlotToggled(form.plotAccess, plotId) })
  }
  function togglePlotPermission(plotId, key) {
    setForm({ ...form, plotAccess: withPlotPermissionToggled(form.plotAccess, plotId, key) })
  }

  function toggleMemberPlot(member, plotId) {
    updateAccount(member.id, { plotAccess: withPlotToggled(member.plotAccess ?? {}, plotId) })
  }
  function toggleMemberPlotPermission(member, plotId, key) {
    updateAccount(member.id, { plotAccess: withPlotPermissionToggled(member.plotAccess ?? {}, plotId, key) })
  }

  function handleInvite(e) {
    e.preventDefault()
    if (!form.name.trim() || !form.email.trim() || !form.password.trim()) return
    inviteMember(currentUser.farmId, form)
    setForm({ name: '', email: '', password: '', permissions: emptyPermissions, plotAccess: {} })
    setAdding(false)
  }

  return (
    <>
      <Topbar
        title="Users"
        subtitle="Add members to your farm and control exactly what they can do"
        actions={
          <Button onClick={() => setAdding(true)}>
            <UserPlus size={16} /> Add member
          </Button>
        }
      />

      {adding && (
        <Card className="p-6">
          <h2 className="font-display text-base font-semibold text-ink">Add a new member</h2>
          <form onSubmit={handleInvite} className="mt-4 flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                required
                placeholder="Full name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
              <input
                required
                type="email"
                placeholder="Email address"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
              <input
                required
                type="text"
                placeholder="Set a password for this member"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-muted">Farm-wide permissions</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {globalPermissionKeys.map((key) => (
                  <label key={key} className="flex items-center gap-2.5 rounded-xl border border-border px-3.5 py-2.5 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={form.permissions[key]}
                      onChange={() => togglePerm(key)}
                      className="h-4 w-4 accent-[#1E8E5A]"
                    />
                    {PERMISSIONS[key]}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-muted">
                Plot access — grant each plot its own permissions
              </p>
              <PlotAccessPicker
                plots={farmPlots}
                plotAccess={form.plotAccess}
                onTogglePlot={togglePlot}
                onTogglePermission={togglePlotPermission}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button type="submit">
                <Plus size={15} /> Add member
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-ink">Members ({members.length})</h2>
        </div>
        {members.length === 0 ? (
          <p className="p-6 text-sm text-muted">No members invited yet.</p>
        ) : (
          <div className="divide-y divide-border">
            {members.map((m) => {
              const disabled = m.active === false
              return (
              <div key={m.id} className="flex flex-col gap-3 px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                      {m.name}
                      {disabled && <Pill tone="danger">Disabled</Pill>}
                    </p>
                    <p className="text-xs text-muted">{m.email}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {globalPermissionKeys.map((key) => (
                      <label
                        key={key}
                        className="flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(m.permissions?.[key])}
                          onChange={() =>
                            updateMemberPermissions(m.id, { ...m.permissions, [key]: !m.permissions?.[key] })
                          }
                          className="h-3.5 w-3.5 accent-[#1E8E5A]"
                        />
                        {PERMISSIONS[key]}
                      </label>
                    ))}
                    <button
                      aria-label={disabled ? `Enable ${m.name}` : `Disable ${m.name}`}
                      onClick={() => updateAccount(m.id, { active: disabled })}
                      className="rounded-full p-1.5 text-muted hover:bg-canvas hover:text-ink"
                    >
                      {disabled ? <RotateCcw size={14} /> : <Ban size={14} />}
                    </button>
                    <button
                      aria-label={`Remove ${m.name}`}
                      onClick={() => setRemoving(m)}
                      className="rounded-full p-1.5 text-muted hover:bg-danger-50 hover:text-danger-500"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                    Plot access — each plot has its own permissions
                  </p>
                  <PlotAccessPicker
                    plots={farmPlots}
                    plotAccess={m.plotAccess ?? {}}
                    onTogglePlot={(plotId) => toggleMemberPlot(m, plotId)}
                    onTogglePermission={(plotId, key) => toggleMemberPlotPermission(m, plotId, key)}
                  />
                </div>
              </div>
              )
            })}
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.name}?`}
        description="They will immediately lose all access to this farm."
        confirmLabel="Remove member"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          removeMember(removing.id)
          setRemoving(null)
        }}
      />
    </>
  )
}
