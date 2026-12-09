import clsx from 'clsx'

// Four kinds: primary (one per area), secondary (outlined), quiet (text),
// danger (deleting, stopping everything).
const variants = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover border border-transparent',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-2',
  quiet: 'bg-transparent text-ink-2 border border-transparent hover:bg-surface-2 hover:text-ink',
  danger: 'bg-surface text-bad border border-bad/50 hover:bg-bad-soft',
}
const sizes = { md: 'h-9 px-4 text-base', sm: 'h-8 px-3 text-sm' }

export function Button({ variant = 'primary', size = 'md', type = 'button', className, children, ...props }) {
  return (
    <button
      type={type}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-60',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}
