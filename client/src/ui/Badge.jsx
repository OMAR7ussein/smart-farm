import clsx from 'clsx'

// Status label: a soft fill and the matching text colour, small radius.
const tones = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  water: 'bg-water-soft text-water-ink',
  neutral: 'bg-surface-2 text-ink-2',
}

export function Badge({ tone = 'neutral', className, children }) {
  return <span className={clsx('inline-flex shrink-0 items-center whitespace-nowrap rounded-sm px-1.5 text-xs font-semibold leading-5', tones[tone], className)}>{children}</span>
}

export function Dot({ tone = 'neutral', className }) {
  const bg = { ok: 'bg-ok', warn: 'bg-warn-fill', bad: 'bg-bad', water: 'bg-water', neutral: 'bg-muted' }[tone]
  return <span aria-hidden="true" className={clsx('inline-block h-2 w-2 shrink-0 rounded-full', bg, className)} />
}
