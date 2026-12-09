import clsx from 'clsx'
import { useI18n } from '../i18n/I18nProvider'
import { Button } from './Button'
import { errorText } from './errors'

// Page structure shared by every screen:
// - PageHeader: title, one line of context, actions on the end side.
// - Section: a bordered panel with a header row (title, count/actions).
// - Loading / LoadError: the two non-content states, kept quiet.

export function PageHeader({ title, sub, actions }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
      <div className="min-w-0">
        <h1 className="text-xl font-bold">{title}</h1>
        {sub && <div className="mt-1 text-sm text-ink-2">{sub}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function Section({ title, aside, children, className, bodyClassName, flush = false }) {
  return (
    <section className={clsx('rounded-lg border border-line bg-surface', className)}>
      {(title || aside) && (
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5">
          {title && <h2 className="text-md font-bold">{title}</h2>}
          {aside && <div className="flex flex-wrap items-center gap-2 text-sm text-muted">{aside}</div>}
        </div>
      )}
      <div className={clsx(!flush && 'px-4 pb-4', flush && (title || aside) && 'border-t border-line', bodyClassName)}>{children}</div>
    </section>
  )
}

export function Loading() {
  const { t } = useI18n()
  return <p className="text-muted">{t('common.loading')}</p>
}

export function LoadError({ error, onRetry }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-bad">{errorText(t, error)}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  )
}

/** One muted line for "nothing here yet". */
export function Empty({ children, className }) {
  return <p className={clsx('text-sm text-muted', className)}>{children}</p>
}
