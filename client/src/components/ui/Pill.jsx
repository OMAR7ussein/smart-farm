import clsx from 'clsx'

const tones = {
  success: 'bg-accent-50 text-accent-600',
  warning: 'bg-warn-50 text-warn-500',
  danger: 'bg-danger-50 text-danger-500',
  neutral: 'bg-canvas text-muted border border-border',
}

export function Pill({ tone = 'neutral', children, className }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
