import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useFarmData } from '../context/FarmDataContext'
import { PERMISSIONS } from '../data/mockData'
import { Topbar } from '../components/layout/Topbar'
import { Card } from '../components/ui/Card'
import { Pill } from '../components/ui/Pill'
import { Button } from '../components/ui/Button'

const roleLabel = { admin: 'Admin', client: 'Client', member: 'Invited Member' }

export function Profile() {
  const { currentUser } = useAuth()
  const { updateAccount } = useFarmData()
  const [name, setName] = useState(currentUser.name)
  const [saved, setSaved] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordSaved, setPasswordSaved] = useState(false)

  function handleSave(e) {
    e.preventDefault()
    updateAccount(currentUser.id, { name })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  function handleChangePassword(e) {
    e.preventDefault()
    setPasswordError('')
    if (currentPassword !== currentUser.password) {
      setPasswordError('Current password is incorrect.')
      return
    }
    if (!newPassword.trim()) {
      setPasswordError('Enter a new password.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.')
      return
    }
    updateAccount(currentUser.id, { password: newPassword })
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setPasswordSaved(true)
    setTimeout(() => setPasswordSaved(false), 2000)
  }

  return (
    <>
      <Topbar title="Profile" subtitle="Your account details" />

      <Card className="p-6">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-sidebar text-lg font-bold text-accent-400">
            {currentUser.avatarInitials ?? currentUser.name.slice(0, 2).toUpperCase()}
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-ink">{currentUser.name}</h2>
            <p className="text-sm text-muted">{currentUser.email}</p>
          </div>
          <Pill tone="success" className="ml-auto">
            {roleLabel[currentUser.role]}
          </Pill>
        </div>

        <form onSubmit={handleSave} className="mt-6 flex flex-col gap-4 border-t border-border pt-6">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-muted">Full name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-muted">Email</label>
            <input
              value={currentUser.email}
              disabled
              className="rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-sm text-muted outline-none"
            />
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" className="w-fit">
              Save changes
            </Button>
            {saved && <span className="text-sm font-medium text-accent-600">Saved.</span>}
          </div>
        </form>
      </Card>

      <Card className="p-6">
        <h2 className="font-display text-base font-semibold text-ink">Change password</h2>
        <form onSubmit={handleChangePassword} className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-muted">Current password</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-muted">New password</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-muted">Confirm new password</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="rounded-xl border border-border px-3.5 py-2.5 text-sm outline-none focus:border-accent-500"
              />
            </div>
          </div>

          {passwordError && <p className="text-xs font-medium text-danger-500">{passwordError}</p>}

          <div className="flex items-center gap-3">
            <Button type="submit" className="w-fit">
              Update password
            </Button>
            {passwordSaved && <span className="text-sm font-medium text-accent-600">Password updated.</span>}
          </div>
        </form>
      </Card>

      {currentUser.role === 'member' && (
        <Card className="p-6">
          <h2 className="font-display text-base font-semibold text-ink">Your permissions</h2>
          <p className="mt-1 text-sm text-muted">Set by the farm owner. Contact them to request changes.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {Object.entries(PERMISSIONS).map(([key, label]) => (
              <Pill key={key} tone={currentUser.permissions?.[key] ? 'success' : 'neutral'}>
                {label}
              </Pill>
            ))}
          </div>
        </Card>
      )}
    </>
  )
}
