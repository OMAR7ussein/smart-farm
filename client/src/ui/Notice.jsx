import clsx from 'clsx'

// An inline message inside a page or form: a thin bordered strip in the
// status colour. No icons, no dismiss button.
const tones = {
  ok: 'border-ok/30 bg-ok-soft text-ink',
  warn: 'border-warn/30 bg-warn-soft text-ink',
  bad: 'border-bad/30 bg-bad-soft text-ink',
  water: 'border-water/30 bg-water-soft text-ink',
  neutral: 'border-line bg-surface-2 text-ink',
}

export function Notice({ tone = 'neutral', className, children }) {
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={clsx('rounded-md border px-3 py-2 text-sm', tones[tone], className)}>
      {children}
    </div>
  )
}
