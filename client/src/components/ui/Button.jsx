import clsx from 'clsx'

export function Button({ variant = 'primary', className, children, ...props }) {
  const base = 'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
  const variants = {
    primary: 'bg-accent-500 text-white hover:bg-accent-600',
    ghost: 'bg-transparent text-ink border border-border hover:bg-canvas',
    danger: 'bg-danger-500 text-white hover:opacity-90',
  }
  return (
    <button className={clsx(base, variants[variant], className)} {...props}>
      {children}
    </button>
  )
}
