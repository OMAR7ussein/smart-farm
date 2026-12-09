import clsx from 'clsx'
import { useId } from 'react'

// Form controls. Labels sit above the control; hints and errors below in 12 px.
// Every control is 40 px high (36 px for `size="sm"`) so rows line up.

const control =
  'w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-muted focus:border-primary focus:outline-none disabled:bg-surface-2 disabled:text-muted'

function Wrap({ label, hint, error, id, className, children }) {
  return (
    <div className={clsx('flex min-w-0 flex-col gap-1', className)}>
      {label && (
        <label htmlFor={id} className="text-sm font-semibold text-ink-2">
          {label}
        </label>
      )}
      {children}
      {error ? <p className="text-xs text-bad">{error}</p> : hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  )
}

export function Field({ label, hint, error, id, className, size = 'md', ...input }) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Wrap label={label} hint={hint} error={error} id={fid} className={className}>
      <input id={fid} className={clsx(control, size === 'sm' ? 'h-9' : 'h-10')} aria-invalid={Boolean(error)} {...input} />
    </Wrap>
  )
}

export function SelectField({ label, hint, error, id, className, size = 'md', options, children, ...select }) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Wrap label={label} hint={hint} error={error} id={fid} className={className}>
      <select id={fid} className={clsx(control, 'pe-8', size === 'sm' ? 'h-9' : 'h-10')} {...select}>
        {options
          ? options.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))
          : children}
      </select>
    </Wrap>
  )
}

export function TextArea({ label, hint, error, id, className, rows = 3, ...area }) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Wrap label={label} hint={hint} error={error} id={fid} className={className}>
      <textarea id={fid} rows={rows} className={clsx(control, 'py-2 leading-6')} {...area} />
    </Wrap>
  )
}

/** Checkbox with its label on the reading-end side of the box. */
export function Check({ label, hint, className, ...input }) {
  return (
    <label className={clsx('flex cursor-pointer items-start gap-2.5', input.disabled && 'cursor-not-allowed opacity-60', className)}>
      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--primary)]" {...input} />
      <span className="min-w-0">
        <span className="block text-base">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  )
}

/** A row of mutually exclusive options (e.g. 7 / 14 / 30 days). */
export function Segmented({ value, onChange, options, label, size = 'md' }) {
  return (
    <div role="radiogroup" aria-label={label} className={clsx('inline-flex rounded-md border border-line-strong bg-surface p-0.5', size === 'sm' ? 'h-8' : 'h-9')}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={clsx(
            'rounded-sm px-3 text-sm font-semibold whitespace-nowrap',
            value === v ? 'bg-primary-soft text-primary' : 'text-ink-2 hover:text-ink',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
