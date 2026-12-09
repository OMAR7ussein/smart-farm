import clsx from 'clsx'

// Dense data tables: 12 px header on the quiet fill, rows separated by lines.
// Wide tables scroll sideways inside their panel on small screens.

export function Table({ children, minWidth = 640, className }) {
  return (
    <div className="overflow-x-auto">
      <table className={clsx('w-full border-collapse text-base', className)} style={{ minWidth }}>
        {children}
      </table>
    </div>
  )
}

export function THead({ children }) {
  return (
    <thead>
      <tr className="border-b border-line bg-surface-2 text-xs text-muted">{children}</tr>
    </thead>
  )
}

export function Th({ children, end, className }) {
  return <th className={clsx('px-4 py-1.5 font-semibold', end ? 'text-end' : 'text-start', className)}>{children}</th>
}

export function Tr({ children, className }) {
  return <tr className={clsx('border-b border-line last:border-b-0', className)}>{children}</tr>
}

export function Td({ children, end, className, ...props }) {
  return (
    <td className={clsx('px-4 py-2.5 align-middle', end && 'text-end', className)} {...props}>
      {children}
    </td>
  )
}
