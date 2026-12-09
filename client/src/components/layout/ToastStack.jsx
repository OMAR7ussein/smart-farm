import { useEffect } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useFarmData } from '../../context/FarmDataContext'

const AUTO_DISMISS_MS = 6000

// Shows a pop-up for every newly-raised alert (low soil moisture, low water
// tank level, …), on top of whatever page the user is on, auto-dismissing
// after a few seconds. The alert itself still lives on in the Alerts page
// until dismissed there — this is just the "something just happened" nudge.
export function ToastStack() {
  const { currentUser } = useAuth()
  const { farms, toasts, dismissToast } = useFarmData()

  const farmId = currentUser?.farmId ?? farms[0]?.id

  // A member only gets toasts for plots they actually have access to (same
  // rule as which plots they can see elsewhere); farm-wide alerts (no
  // plotId, e.g. low tank level) reach everyone on that farm.
  const visible = toasts.filter((t) => {
    if (t.farmId !== farmId) return false
    if (t.plotId && currentUser?.role === 'member') {
      return Boolean(currentUser.plotAccess?.[t.plotId]?.viewReports)
    }
    return true
  })

  return (
    <div className="pointer-events-none fixed right-6 top-6 z-50 flex w-[340px] flex-col gap-2.5">
      {visible.map((t) => (
        <Toast key={t.id} toast={t} onDismiss={() => dismissToast(t.id)} />
      ))}
    </div>
  )
}

function Toast({ toast, onDismiss }) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, AUTO_DISMISS_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast.id])

  return (
    <div className="toast-pop-in pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-surface px-4 py-3.5 shadow-lg ring-1 ring-black/5">
      <div className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-danger-50 text-danger-500">
        <AlertTriangle size={15} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-danger-500">Alert</p>
        <p className="mt-0.5 text-sm text-ink">{toast.message}</p>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="flex-shrink-0 text-muted hover:text-ink"
      >
        <X size={15} />
      </button>
    </div>
  )
}
