import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { ar } from './ar'
import { en } from './en'

// Arabic (default, right-to-left) and English. Every visible text comes from
// ar.js / en.js through t('section.key', { vars }). Numbers and dates use
// the language's own formats (Arabic: Egyptian digits and month names).
const I18nContext = createContext(null)
const KEY = 'sf.lang'
const dictionaries = { AR: ar, EN: en }

function lookup(dict, key) {
  return key.split('.').reduce((node, part) => node?.[part], dict)
}

export function I18nProvider({ children }) {
  const [language, setLanguageState] = useState(() => (localStorage.getItem(KEY) === 'EN' ? 'EN' : 'AR'))

  useEffect(() => {
    const html = document.documentElement
    html.lang = language === 'AR' ? 'ar' : 'en'
    html.dir = language === 'AR' ? 'rtl' : 'ltr'
    document.title = dictionaries[language].app.title
  }, [language])

  const value = useMemo(() => {
    const dict = dictionaries[language]
    const locale = language === 'AR' ? 'ar-EG' : 'en-GB'
    const nf = new Map()
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })

    function t(key, vars = {}) {
      const s = lookup(dict, key) ?? lookup(en, key) ?? key
      return typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : '')) : s
    }

    function number(n, digits = 0) {
      if (n === null || n === undefined || Number.isNaN(n)) return '—'
      if (!nf.has(digits)) nf.set(digits, new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 }))
      return nf.get(digits).format(n)
    }

    function relative(date) {
      if (!date) return '—'
      const s = (new Date(date).getTime() - Date.now()) / 1000
      const abs = Math.abs(s)
      if (abs < 45) return t('time.now')
      if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute')
      if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour')
      return rtf.format(Math.round(s / 86400), 'day')
    }

    function date(d, opts = { day: 'numeric', month: 'short' }) {
      return d ? new Intl.DateTimeFormat(locale, { timeZone: 'Africa/Cairo', ...opts }).format(new Date(d)) : '—'
    }

    /** "9 Dec, 14:30" in the farm's time zone. */
    function dateTime(d) {
      return date(d, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    }

    /** "06:30" from the API, with the language's digits. */
    function clock(hhmm) {
      if (!hhmm) return '—'
      const two = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2, useGrouping: false })
      const [h, m] = hhmm.split(':').map(Number)
      return `${two.format(h)}:${two.format(m)}`
    }

    /** Seconds as "4 min 30 s" / "٤ د ٣٠ ث". */
    function duration(s) {
      if (s === null || s === undefined) return '—'
      const m = Math.floor(s / 60)
      const r = Math.round(s % 60)
      if (!m) return t('common.seconds', { value: number(r) })
      return r ? t('common.minSec', { m: number(m), s: number(r) }) : t('common.minutes', { value: number(m) })
    }

    return {
      language,
      dir: language === 'AR' ? 'rtl' : 'ltr',
      setLanguage(l) {
        localStorage.setItem(KEY, l)
        setLanguageState(l)
      },
      t,
      fmt: { number, relative, date, dateTime, duration, clock },
    }
  }, [language])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return useContext(I18nContext)
}
