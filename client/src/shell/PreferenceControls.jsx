import clsx from 'clsx'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useI18n } from '../i18n/I18nProvider'
import { useTheme } from '../theme/ThemeProvider'

const THEMES = [
  ['LIGHT', Sun],
  ['DARK', Moon],
  ['SYSTEM', Monitor],
]

// Language switch + light / dark / system.
export function PreferenceControls() {
  const { t, language } = useI18n()
  const { preference } = useTheme()
  const { savePreference } = useAuth()

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => savePreference({ language: language === 'AR' ? 'EN' : 'AR' })}
        lang={language === 'AR' ? 'en' : 'ar'}
        className="h-8 rounded-md border border-line-strong px-2.5 text-sm font-semibold text-ink-2 hover:bg-surface-2"
      >
        {t('common.switchLanguage')}
      </button>
      <div
        role="radiogroup"
        aria-label={t('common.theme')}
        className="flex h-8 items-center rounded-md border border-line-strong p-0.5"
      >
        {THEMES.map(([value, Icon]) => {
          const active = preference === value
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              title={t(`common.themes.${value}`)}
              aria-label={t(`common.themes.${value}`)}
              onClick={() => savePreference({ theme: value })}
              className={clsx(
                'flex h-full w-7 items-center justify-center rounded-sm',
                active ? 'bg-primary-soft text-primary' : 'text-muted hover:text-ink',
              )}
            >
              <Icon size={15} strokeWidth={1.75} />
            </button>
          )
        })}
      </div>
    </div>
  )
}
