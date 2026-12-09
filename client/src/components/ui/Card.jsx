import clsx from 'clsx'

export function Card({ children, className, ...props }) {
  return (
    <div
      className={clsx(
        'bg-surface border border-border rounded-2xl shadow-[0_1px_2px_rgba(20,40,30,0.04)]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export function StatCard({ label, value, valueClassName, hint }) {
  return (
    <Card className="p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className={clsx('mt-1.5 font-display text-[28px] font-bold text-ink', valueClassName)}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </Card>
  )
}
