import clsx from 'clsx'

// Underlined tabs for switching between parts of one page.
export function Tabs({ value, onChange, tabs, label }) {
  return (
    <div role="tablist" aria-label={label} className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map(([v, text, count]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={value === v}
          onClick={() => onChange(v)}
          className={clsx(
            '-mb-px flex h-10 items-center gap-1.5 border-b-2 px-3 text-base whitespace-nowrap',
            value === v ? 'border-primary font-semibold text-ink' : 'border-transparent text-ink-2 hover:text-ink',
          )}
        >
          {text}
          {count > 0 && <span className="num rounded-sm bg-warn-soft px-1.5 text-xs font-semibold text-warn">{count}</span>}
        </button>
      ))}
    </div>
  )
}
