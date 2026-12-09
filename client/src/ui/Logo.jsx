// Product mark: a plot seen from above — rows of furrows with one water line.
export function LogoMark({ size = 28, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" className={className} aria-hidden="true">
      <rect x="1" y="1" width="26" height="26" rx="5" fill="var(--primary)" />
      <path d="M6 9h16M6 14h16M6 19h16" stroke="var(--on-primary)" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
      <path d="M6 14h9" stroke="var(--on-primary)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

export function Logo({ name, className }) {
  return (
    <span className={className} style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <LogoMark />
      <span className="text-md font-bold tracking-tight">{name}</span>
    </span>
  )
}
