import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { X } from 'lucide-react'
import { onLive, startLive } from '../api/realtime'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { alertText } from '../ui/alerts'
import { useFarm } from './FarmProvider'

// Opens the live stream for the signed-in session and shows short pop-ups:
// - a new alert (only when "in-app alerts" is on; the server leaves the alert
//   out of the event otherwise), for the farm being looked at;
// - a command of yours the controller refused or never answered.
const SHOW_MS = 8000
const MAX = 3
const TONE = { CRITICAL: 'border-s-bad', WARNING: 'border-s-warn-fill', INFO: 'border-s-line-strong' }

export function LiveUpdates() {
  const { user } = useAuth()
  const { farm } = useFarm()
  const { t } = useI18n()
  const [toasts, setToasts] = useState([])
  const farmId = useRef(farm?.id)
  useEffect(() => {
    farmId.current = farm?.id
  }, [farm?.id])

  useEffect(() => startLive(), [user.id])

  useEffect(() => {
    const push = (toast) => {
      const id = `${Date.now()}-${Math.random()}`
      setToasts((list) => [...list.slice(-(MAX - 1)), { ...toast, id }])
      setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), SHOW_MS)
    }
    return onLive(({ type, data }) => {
      if (type === 'alert' && data.alert && data.farmId === farmId.current) {
        const names = data.plotId ? { [data.plotId]: data.plotName } : {}
        push({ tone: data.alert.severity, text: alertText(t, data.alert, names), critical: data.alert.severity === 'CRITICAL' })
      }
      if (type === 'command' && data.issuedById === user.id && ['REJECTED', 'EXPIRED'].includes(data.status)) {
        const key = `live.commandFailed.${data.error}`
        push({ tone: 'WARNING', text: t(key) === key ? t('live.commandFailed.default') : t(key), critical: true })
      }
    })
  }, [t, user.id])

  if (!toasts.length) return null
  return (
    <div className="fixed bottom-4 end-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 print:hidden">
      {toasts.map((x) => (
        <div
          key={x.id}
          role={x.critical ? 'alert' : 'status'}
          className={clsx('flex items-start gap-3 rounded-md border border-line border-s-4 bg-surface px-3 py-2.5 text-sm shadow-sm', TONE[x.tone])}
        >
          <p className="flex-1 leading-relaxed">{x.text}</p>
          <button
            type="button"
            onClick={() => setToasts((list) => list.filter((y) => y.id !== x.id))}
            aria-label={t('live.close')}
            className="-me-1 p-0.5 text-muted hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  )
}
