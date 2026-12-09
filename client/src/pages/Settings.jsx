import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { Topbar } from '../components/layout/Topbar'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'

export function Settings() {
  const { isAdmin, isClient } = useAuth()
  const [notify, setNotify] = useState({ criticalAlerts: true, lowMoisture: true, weeklyReport: false })
  const [units, setUnits] = useState('metric')
  const [saved, setSaved] = useState(false)

  function toggle(key) {
    setNotify({ ...notify, [key]: !notify[key] })
  }

  function handleSave(e) {
    e.preventDefault()
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <>
      <Topbar title="Settings" subtitle="Notifications and farm preferences" />

      <form onSubmit={handleSave} className="flex flex-col gap-5">
        <Card className="p-6">
          <h2 className="font-display text-base font-semibold text-ink">Notifications</h2>
          <div className="mt-4 flex flex-col gap-3">
            {[
              { key: 'criticalAlerts', label: 'Critical device & valve alerts' },
              { key: 'lowMoisture', label: 'Low soil moisture warnings' },
              { key: 'weeklyReport', label: 'Weekly water usage summary email' },
            ].map(({ key, label }) => (
              <label key={key} className="flex items-center justify-between rounded-xl border border-border px-4 py-3">
                <span className="text-sm text-ink">{label}</span>
                <input
                  type="checkbox"
                  checked={notify[key]}
                  onChange={() => toggle(key)}
                  className="h-4 w-4 accent-[#1E8E5A]"
                />
              </label>
            ))}
          </div>
        </Card>

        <Card className="p-6">
          <h2 className="font-display text-base font-semibold text-ink">Units</h2>
          <div className="mt-4 flex gap-3">
            {['metric', 'imperial'].map((u) => (
              <button
                type="button"
                key={u}
                onClick={() => setUnits(u)}
                className={`rounded-xl border px-4 py-2.5 text-sm font-semibold capitalize ${
                  units === u ? 'border-accent-500 bg-accent-50 text-accent-600' : 'border-border text-ink'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Liters & °C vs. gallons & °F across the dashboard.</p>
        </Card>

        {(isAdmin || isClient) && (
          <Card className="p-6">
            <h2 className="font-display text-base font-semibold text-ink">Platform</h2>
            <p className="mt-1 text-sm text-muted">
              {isAdmin
                ? 'Admin account — manages client onboarding and platform-wide oversight.'
                : 'Client account — full control over your farm, plots, and invited members.'}
            </p>
          </Card>
        )}

        <div className="flex items-center gap-3">
          <Button type="submit">Save changes</Button>
          {saved && <span className="text-sm font-medium text-accent-600">Saved.</span>}
        </div>
      </form>
    </>
  )
}
