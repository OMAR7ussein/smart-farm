import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useFarm } from './FarmProvider'

// One line above every page while the subscription needs attention:
// ending soon, in the grace days, or ended (read-only).
export function SubscriptionNotice() {
  const { user } = useAuth()
  const { subscription } = useFarm()
  const { t, fmt } = useI18n()
  const s = subscription?.status
  if (!s) return null

  const long = { day: 'numeric', month: 'long' }
  let text = null
  let tone = 'warn'
  if (user.role === 'MEMBER') {
    if (s.readOnly) text = t('subscription.expiredMember')
  } else if (s.readOnly) {
    text = t('subscription.expired')
    tone = 'bad'
  } else if (s.reviewHoldUntil) text = t('subscription.reviewHold', { date: fmt.date(s.reviewHoldUntil, long) })
  else if (s.state === 'GRACE') text = t('subscription.grace', { date: fmt.date(s.endsAt, long), graceDate: fmt.date(s.graceEndsAt, long) })
  else if (s.state === 'EXPIRING') text = t('subscription.expiring', { date: fmt.date(s.endsAt, long) })
  if (!text) return null

  return (
    <div
      className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-2 text-sm ${
        tone === 'bad' ? 'border-bad/30 bg-bad-soft' : 'border-warn/30 bg-warn-soft'
      }`}
    >
      <p className="text-ink">{text}</p>
      {user.role === 'CLIENT' && (
        <Link to="/subscription" className="font-semibold text-primary hover:underline">
          {t('subscription.pay')}
        </Link>
      )}
    </div>
  )
}
