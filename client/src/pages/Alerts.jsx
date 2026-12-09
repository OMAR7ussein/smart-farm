import { AlertTriangle, Check } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useFarmData } from '../context/FarmDataContext'
import { Topbar } from '../components/layout/Topbar'
import { Card } from '../components/ui/Card'
import { Pill } from '../components/ui/Pill'
import { Button } from '../components/ui/Button'

const severityTone = { critical: 'danger', warning: 'warning' }

export function Alerts() {
  const { currentUser } = useAuth()
  const { farms, getAlertsByFarm, dismissAlert } = useFarmData()
  const farm = farms.find((f) => f.id === currentUser.farmId) ?? farms[0]
  const alerts = getAlertsByFarm(farm.id)

  return (
    <>
      <Topbar title="Alerts & Notifications" subtitle={`${farm.name} — ${alerts.length} active alert(s)`} />

      <Card className="overflow-hidden">
        {alerts.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-12 text-center">
            <Check size={28} className="text-accent-500" aria-hidden="true" />
            <p className="text-sm text-muted">No active alerts. Everything looks healthy.</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {alerts.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-4 px-5 py-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${
                      a.severity === 'critical' ? 'bg-danger-50 text-danger-500' : 'bg-warn-50 text-warn-500'
                    }`}
                  >
                    <AlertTriangle size={15} />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-ink">{a.message}</p>
                    <p className="mt-0.5 text-xs text-muted">{a.time}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Pill tone={severityTone[a.severity]}>{a.severity}</Pill>
                  <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => dismissAlert(a.id)}>
                    Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  )
}
