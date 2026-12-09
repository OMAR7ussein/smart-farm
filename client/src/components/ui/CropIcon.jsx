// Fully-colored crop icons (flat-fill, not just outlines) used to mark a
// plot's crop type across the app. Admins pick one explicitly when adding a
// plot (see ICON_OPTIONS); older/seeded plots without a stored `icon` fall
// back to a guess based on their crop name.

function TomatoIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="14" r="7.2" fill="#E5533D" />
      <path
        d="M8.3 7.6c1-1.4 2.3-2 3.7-2s2.7.6 3.7 2"
        stroke="#3C8A4C"
        strokeWidth="1.8"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M12 5v2.4" stroke="#3C8A4C" strokeWidth="1.8" strokeLinecap="round" />
      <ellipse cx="9.8" cy="11.5" rx="1.6" ry="1" fill="#FFFFFF" opacity="0.25" />
    </svg>
  )
}

function PepperIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="M12 3.2c-.7 0-1.2.5-1.2 1.1 0 .4.2.7.5.9-2.3.9-4 3.6-4 6.8 0 4 2.2 7.1 4.9 7.1h.6c2.7 0 4.9-3.1 4.9-7.1 0-3.2-1.7-5.9-4-6.8.3-.2.5-.5.5-.9 0-.6-.5-1.1-1.2-1.1Z"
        fill="#3FA34D"
      />
      <path d="M12 3.2v2.2" stroke="#2E7D3A" strokeWidth="1.3" strokeLinecap="round" />
      <ellipse cx="9.8" cy="9.5" rx="1" ry="2.6" fill="#FFFFFF" opacity="0.2" transform="rotate(-12 9.8 9.5)" />
    </svg>
  )
}

function CucumberIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <g transform="rotate(-25 12 12)">
        <rect x="2" y="9" width="20" height="6" rx="3" fill="#4CAF50" />
        <path d="M7 9v6M11 9v6M15 9v6" stroke="#2E7D32" strokeWidth="1" opacity="0.55" />
        <rect x="3" y="9.5" width="18" height="1.6" rx="0.8" fill="#FFFFFF" opacity="0.2" />
      </g>
    </svg>
  )
}

function StrawberryIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="M6 9c0 5 2.7 11 6 11s6-6 6-11c0-1.7-1.3-3-3-3-1 0-1.8.4-2.3 1.1-.2.3-.7.3-.9 0C11.3 6.4 10.5 6 9.5 6 7.8 6 6 7.3 6 9Z"
        fill="#E8435A"
      />
      <path
        d="M8.5 5c1-1 2.2-1.3 3.5-.6 1.3-.7 2.5-.4 3.5.6"
        stroke="#3C8A4C"
        strokeWidth="1.5"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M12 4.4V7" stroke="#3C8A4C" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="10" cy="12" r="0.55" fill="#FFE9A8" />
      <circle cx="14" cy="12" r="0.55" fill="#FFE9A8" />
      <circle cx="12" cy="15.3" r="0.55" fill="#FFE9A8" />
      <circle cx="9.6" cy="15.8" r="0.5" fill="#FFE9A8" />
      <circle cx="14.4" cy="15.8" r="0.5" fill="#FFE9A8" />
    </svg>
  )
}

function LettuceIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <ellipse cx="12" cy="15.5" rx="7.2" ry="5.3" fill="#6FBE57" transform="rotate(-8 12 15.5)" />
      <ellipse cx="12.3" cy="13" rx="5.4" ry="4.3" fill="#8DD16B" transform="rotate(6 12.3 13)" />
      <ellipse cx="12" cy="10.8" rx="3.8" ry="3.1" fill="#B6E59A" />
    </svg>
  )
}

function SproutIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 21v-8" stroke="#3C8A4C" strokeWidth="2" strokeLinecap="round" />
      <path d="M12 14.5c0-3.5-2.5-6-6-6 0 3.5 2.5 6 6 6Z" fill="#4CAF50" />
      <path d="M12 11.3c0-3 2.3-5.3 5.3-5.3 0 3-2.3 5.3-5.3 5.3Z" fill="#6FBE57" />
    </svg>
  )
}

// Icon choices shown to an admin when adding a plot.
export const ICON_OPTIONS = [
  { key: 'tomato', label: 'Tomato', Icon: TomatoIcon },
  { key: 'pepper', label: 'Pepper', Icon: PepperIcon },
  { key: 'cucumber', label: 'Cucumber', Icon: CucumberIcon },
  { key: 'strawberry', label: 'Strawberry', Icon: StrawberryIcon },
  { key: 'lettuce', label: 'Lettuce / leafy green', Icon: LettuceIcon },
  { key: 'sprout', label: 'Other / herb', Icon: SproutIcon },
]

const ICON_BY_KEY = Object.fromEntries(ICON_OPTIONS.map((o) => [o.key, o.Icon]))

// Fallback guess from the crop name, for plots created before the icon
// picker existed (or where no icon was stored).
const CROP_NAME_GUESS = [
  { test: /tomato/i, key: 'tomato' },
  { test: /pepper/i, key: 'pepper' },
  { test: /cucumber/i, key: 'cucumber' },
  { test: /strawberr/i, key: 'strawberry' },
  { test: /lettuce|salad|spinach|kale|cabbage/i, key: 'lettuce' },
]

/**
 * Renders a fully-colored icon for a plot: uses the explicitly chosen
 * `icon` key when present, otherwise guesses from the crop name, otherwise
 * falls back to a generic sprout.
 */
export function CropIcon({ crop, icon, size = 16, className }) {
  const key = icon && ICON_BY_KEY[icon] ? icon : CROP_NAME_GUESS.find((m) => m.test.test(crop ?? ''))?.key ?? 'sprout'
  const Icon = ICON_BY_KEY[key] ?? SproutIcon
  return <Icon size={size} className={className} />
}
