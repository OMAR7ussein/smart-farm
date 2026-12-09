import { Bell } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useFarmData } from '../../context/FarmDataContext'

export function Topbar({ title, subtitle, actions }) {
  const { currentUser } = useAuth()
  const { farms, getAlertsByFarm } = useFarmData()
  const navigate = useNavigate()
  const farmId = currentUser.farmId ?? farms[0]?.id
  const alertCount = farmId ? getAlertsByFarm(farmId).length : 0

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="font-display text-xl font-bold text-ink sm:text-[26px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/alerts')}
          className={
            alertCount > 0
              ? 'inline-flex items-center gap-2 rounded-xl border border-danger-500/30 bg-danger-50 px-4 py-2.5 text-sm font-semibold text-danger-500 hover:bg-danger-500/10'
              : 'inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas'
          }
        >
          <Bell size={16} aria-hidden="true" />
          <span className={alertCount > 0 ? 'font-bold' : ''}>{alertCount}</span> alerts
        </button>

        {actions}
      </div>
    </div>
  )
}
