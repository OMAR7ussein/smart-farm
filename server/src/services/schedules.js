import { addDays, dateOnly, localDate, weekday, zonedToUtc } from './time.js'

// Scheduled irrigation rules shared by the API and the device link. The Pi
// decides what runs (pi/smartfarm/scheduler.py); these functions mirror its
// rules exactly so the website shows the same "next run" the Pi will do.

const REPEAT_TO_PI = { ONCE: 'once', DAILY: 'daily', WEEKLY: 'weekly' }

/** Does the schedule have an occurrence on local day `day` ("YYYY-MM-DD")? Same as scheduler.occurrence_on. */
export function occursOn(s, day) {
  if (s.repeat === 'ONCE') return dateOnly(s.onceDate) === day
  if (s.startDate && day < dateOnly(s.startDate)) return false
  if (s.endDate && day > dateOnly(s.endDate)) return false
  if (s.repeat === 'DAILY') return true
  if (s.repeat === 'WEEKLY') return s.weekdays.includes(weekday(day))
  return false
}

/** The next time the schedule will start, from `now`, or null (paused / finished). */
export function nextRunAt(s, tz, now = new Date()) {
  if (s.paused) return null
  const today = localDate(now, tz)
  if (s.repeat === 'ONCE') {
    const at = zonedToUtc(dateOnly(s.onceDate), s.startTime, tz)
    return at >= now ? at : null
  }
  if (s.endDate && dateOnly(s.endDate) < today) return null
  // Weekly needs at most 7 days past the start date; start may be in the future.
  const first = s.startDate && dateOnly(s.startDate) > today ? dateOnly(s.startDate) : today
  for (let i = 0; i < 8; i += 1) {
    const day = addDays(first, i)
    if (!occursOn(s, day)) continue
    const at = zonedToUtc(day, s.startTime, tz)
    if (at >= now) return at
  }
  return null
}

/** One schedule in the shape of pi/docs/MQTT.md → "schedules". `channel` is the plot number on the Pi. */
export function scheduleToPi(s, channel) {
  const out = { id: s.id, plot: channel, time: s.startTime, liters: s.liters, repeat: REPEAT_TO_PI[s.repeat] }
  if (s.repeat === 'ONCE') out.date = dateOnly(s.onceDate)
  if (s.repeat === 'WEEKLY') out.weekdays = [...s.weekdays].sort((a, b) => a - b)
  if (s.repeat !== 'ONCE') {
    out.start_date = dateOnly(s.startDate)
    out.end_date = dateOnly(s.endDate)
  }
  out.paused = s.paused
  return out
}
