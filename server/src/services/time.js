// Wall-clock helpers for a farm's IANA time zone (Africa/Cairo by default),
// built on Intl so they follow DST without a date library. Schedules are
// stored and sent to the Pi as local "YYYY-MM-DD" / "HH:mm"; these convert
// between that and real instants for display (next run, report days).

const formatters = new Map()
function formatter(tz) {
  if (!formatters.has(tz)) {
    formatters.set(
      tz,
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    )
  }
  return formatters.get(tz)
}

/** Local calendar parts of an instant in `tz`. */
export function zonedParts(date, tz) {
  const p = Object.fromEntries(formatter(tz).formatToParts(date).map((x) => [x.type, x.value]))
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute, second: +p.second }
}

/** "YYYY-MM-DD" of an instant in `tz`. */
export function localDate(date, tz) {
  const { year, month, day } = zonedParts(date, tz)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** "HH:mm" of an instant in `tz`. */
export function localTime(date, tz) {
  const { hour, minute } = zonedParts(date, tz)
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function offsetMs(date, tz) {
  const p = zonedParts(date, tz)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000
}

/** The instant when the wall clock in `tz` shows `dateStr` ("YYYY-MM-DD") `timeStr` ("HH:mm"). */
export function zonedToUtc(dateStr, timeStr, tz) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh, mm] = timeStr.split(':').map(Number)
  const wall = Date.UTC(y, m - 1, d, hh, mm)
  let t = wall - offsetMs(new Date(wall), tz)
  // Second pass fixes the offset when a DST change falls between the guess and the answer.
  t = wall - offsetMs(new Date(t), tz)
  return new Date(t)
}

/** Adds whole calendar days to "YYYY-MM-DD". */
export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** Day of week of "YYYY-MM-DD": 0 = Sunday … 6 = Saturday (JavaScript getDay, as on the Pi). */
export function weekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/** A Prisma @db.Date value → "YYYY-MM-DD" (or null). */
export function dateOnly(value) {
  return value ? value.toISOString().slice(0, 10) : null
}

/** Is this a valid IANA time zone name? */
export function isTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}
