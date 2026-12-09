import clsx from 'clsx'

// Thin horizontal meter: the reading as a filled bar, the plot's threshold as
// a tick. Fills from the reading direction's start (right in Arabic).
export function MoistureMeter({ value, threshold, className }) {
  const known = value !== null && value !== undefined
  const low = known && value < threshold
  return (
    <div className={clsx('relative h-1.5 w-full rounded-sm bg-surface-2', className)} aria-hidden="true">
      {known && (
        <div
          className={clsx('absolute inset-y-0 start-0 rounded-sm', low ? 'bg-warn-fill' : 'bg-water')}
          style={{ width: `${Math.max(2, Math.min(100, value))}%` }}
        />
      )}
      <div className="absolute -top-1 -bottom-1 w-px bg-ink-2" style={{ insetInlineStart: `${threshold}%` }} />
    </div>
  )
}
