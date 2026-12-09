import { describe, expect, it } from 'vitest'
import { addDays, localDate, weekday, zonedToUtc } from '../src/services/time.js'
import { nextRunAt, occursOn, scheduleToPi } from '../src/services/schedules.js'

const TZ = 'Africa/Cairo'
const d = (s) => new Date(`${s}T00:00:00Z`) // a Prisma @db.Date value

describe('farm local time (Africa/Cairo, with DST)', () => {
  it('converts wall-clock time to UTC in winter (UTC+2) and summer (UTC+3)', () => {
    expect(zonedToUtc('2026-12-20', '06:30', TZ).toISOString()).toBe('2026-12-20T04:30:00.000Z')
    expect(zonedToUtc('2026-07-01', '06:30', TZ).toISOString()).toBe('2026-07-01T03:30:00.000Z')
  })

  it('local date around midnight', () => {
    expect(localDate(new Date('2026-12-19T22:30:00Z'), TZ)).toBe('2026-12-20')
    expect(localDate(new Date('2026-12-19T21:59:00Z'), TZ)).toBe('2026-12-19')
  })

  it('weekday is 0 = Sunday, like the Pi', () => {
    expect(weekday('2026-12-20')).toBe(0)
    expect(weekday('2026-12-26')).toBe(6)
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('schedule rules (same as pi/smartfarm/scheduler.py)', () => {
  const daily = { repeat: 'DAILY', startTime: '06:30', weekdays: [], paused: false, startDate: null, endDate: null }

  it('start and end dates are inclusive', () => {
    const s = { ...daily, startDate: d('2026-12-10'), endDate: d('2026-12-12') }
    expect(['2026-12-09', '2026-12-10', '2026-12-12', '2026-12-13'].map((x) => occursOn(s, x))).toEqual([false, true, true, false])
  })

  it('next run: later today, else tomorrow; none when paused or finished', () => {
    const now = new Date('2026-12-20T04:00:00Z') // 06:00 in Cairo
    expect(nextRunAt(daily, TZ, now).toISOString()).toBe('2026-12-20T04:30:00.000Z')
    expect(nextRunAt({ ...daily, startTime: '05:00' }, TZ, now).toISOString()).toBe('2026-12-21T03:00:00.000Z')
    expect(nextRunAt({ ...daily, paused: true }, TZ, now)).toBeNull()
    expect(nextRunAt({ ...daily, endDate: d('2026-12-19') }, TZ, now)).toBeNull()
  })

  it('weekly: the next matching weekday, from a future start date', () => {
    const s = { ...daily, repeat: 'WEEKLY', weekdays: [3], startDate: d('2027-01-01') } // Wednesdays from 1 Jan
    expect(nextRunAt(s, TZ, new Date('2026-12-20T04:00:00Z')).toISOString()).toBe('2027-01-06T04:30:00.000Z')
  })

  it('once: only while still ahead', () => {
    const s = { repeat: 'ONCE', onceDate: d('2026-12-20'), startTime: '06:30', paused: false, weekdays: [] }
    expect(nextRunAt(s, TZ, new Date('2026-12-20T04:00:00Z'))).not.toBeNull()
    expect(nextRunAt(s, TZ, new Date('2026-12-20T05:00:00Z'))).toBeNull()
  })

  it('payload for the Pi follows pi/docs/MQTT.md', () => {
    const base = { id: 's1', startTime: '18:00', liters: 1, paused: false, startDate: null, endDate: null }
    expect(scheduleToPi({ ...base, repeat: 'ONCE', onceDate: d('2026-12-20'), weekdays: [] }, 3)).toEqual({
      id: 's1', plot: 3, time: '18:00', liters: 1, repeat: 'once', date: '2026-12-20', paused: false,
    })
    expect(scheduleToPi({ ...base, repeat: 'WEEKLY', weekdays: [4, 0, 2] }, 4)).toEqual({
      id: 's1', plot: 4, time: '18:00', liters: 1, repeat: 'weekly', weekdays: [0, 2, 4], start_date: null, end_date: null, paused: false,
    })
  })
})
