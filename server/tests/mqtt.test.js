import { beforeEach, describe, expect, it, vi } from 'vitest'
import { asUser, createController, createFarm, createUser, login, newApp, prisma, request, resetDb, testOutbox } from './helpers.js'
import { COMMAND_ACK_TIMEOUT_MS, OFFLINE_AFTER_MS, handleDeviceMessage, resetIngestState, watchdog } from '../src/mqtt/ingest.js'

// Step 5: what the server does with each message a Pi sends
// (pi/docs/MQTT.md), the health watchdog, alerts (in-app + email) and the
// live event stream to the website.

const TS = '2026-12-01T10:00:00+02:00' // = 08:00Z
const at = (iso) => new Date(iso)
let farm, farm2, controller, client, member, other

const tele = (over = {}) => ({
  device_id: controller.deviceId,
  ts: TS,
  plots: [
    { plot: 1, moisture_pct: 42.5, raw_v: 1.67, valve: false, mode: 'manual' },
    { plot: 2, moisture_pct: null, raw_v: null, valve: true, mode: 'manual' },
    { plot: 3, moisture_pct: 50, raw_v: 1.2, valve: false, mode: 'auto' },
  ],
  tank_pct: 80,
  tank_level_cm: 14.4,
  flow_lpm: 1.8,
  pump: true,
  active_run: { run_id: 'a1b2c3', plot: 2, source: 'manual', liters: 0.4 },
  queued: [],
  ...over,
})
const send = (kind, payload, opts) => handleDeviceMessage(controller.deviceId, kind, { device_id: controller.deviceId, ts: TS, ...payload }, opts)

beforeEach(async () => {
  await resetDb()
  resetIngestState()
  farm = await createFarm('A')
  farm2 = await createFarm('B')
  controller = await createController(farm.id, { lastSeenAt: new Date() })
  await createController(farm2.id)
  client = await createUser('CLIENT', { farmId: farm.id })
  member = await createUser('MEMBER', { farmId: farm.id, plotAccess: [{ plotId: farm.plots[0].id, controlIrrigation: true }] })
  other = await createUser('CLIENT', { farmId: farm2.id })
  await prisma.device.createMany({
    data: [
      { farmId: farm.id, name: 'Moisture 1', type: 'SENSOR', key: 'moisture-1', plotId: farm.plots[0].id },
      { farmId: farm.id, name: 'Moisture 2', type: 'SENSOR', key: 'moisture-2', plotId: farm.plots[1].id },
      { farmId: farm.id, name: 'Pump', type: 'ACTUATOR', key: 'pump' },
    ],
  })
})

describe('telemetry', () => {
  it('updates the live snapshot, the parts, and one history row per minute', async () => {
    await send('telemetry', tele(), { now: at('2026-12-01T08:00:05Z') })
    const f = await prisma.farm.findUnique({ where: { id: farm.id }, include: { plots: { orderBy: { channel: 'asc' } } } })
    expect(f).toMatchObject({ tankPercent: 80, tankLevelCm: 14.4, flowLpm: 1.8, pumpOn: true })
    expect(f.lastTelemetryAt).toEqual(at(TS))
    expect(f.plots[0]).toMatchObject({ moisture: 42.5, rawV: 1.67, sensorConnected: true, valveOpen: false })
    expect(f.plots[1]).toMatchObject({ moisture: null, sensorConnected: false, valveOpen: true })
    const parts = Object.fromEntries((await prisma.device.findMany({ where: { farmId: farm.id } })).map((d) => [d.key, d.status]))
    expect(parts).toEqual({ 'moisture-1': 'ONLINE', 'moisture-2': 'MALFUNCTION', pump: 'ONLINE' })

    // 10 s later, same minute: no new history row.
    await send('telemetry', tele({ ts: '2026-12-01T10:00:10+02:00' }))
    expect(await prisma.sensorReading.count({ where: { plotId: farm.plots[0].id } })).toBe(1)
    expect(await prisma.farmReading.count({ where: { farmId: farm.id } })).toBe(1)
  })

  it('late (buffered) telemetry goes to history but never overwrites newer readings', async () => {
    await send('telemetry', tele())
    await send('telemetry', tele({ ts: '2026-12-01T09:30:00+02:00', tank_pct: 20, plots: [{ plot: 1, moisture_pct: 10, valve: false }] }))
    expect((await prisma.farm.findUnique({ where: { id: farm.id } })).tankPercent).toBe(80)
    expect((await prisma.plot.findUnique({ where: { id: farm.plots[0].id } })).moisture).toBe(42.5)
    expect(await prisma.farmReading.count({ where: { farmId: farm.id } })).toBe(2)
    // No "low moisture" alert from old data.
    expect(await prisma.alert.count({ where: { type: 'LOW_MOISTURE' } })).toBe(0)
  })

  it('drops invalid messages, unknown devices and controllers not linked to a farm', async () => {
    await send('telemetry', { ...tele(), tank_pct: 'full' })
    await send('telemetry', { ...tele(), ts: 'yesterday' })
    await handleDeviceMessage('dev-unknown', 'telemetry', tele())
    const loose = await createController(null)
    await handleDeviceMessage(loose.deviceId, 'telemetry', { ...tele(), device_id: loose.deviceId })
    expect(await prisma.farmReading.count()).toBe(0)
    // A plot number the farm doesn't have is ignored, the rest is kept.
    await send('telemetry', tele({ plots: [{ plot: 9, moisture_pct: 1, valve: false }] }))
    expect(await prisma.sensorReading.count()).toBe(0)
    expect(await prisma.farmReading.count()).toBe(1)
  })

  it('"low moisture" once when a manual plot drops below its threshold, again only after it recovers', async () => {
    const dry = (ts, m) => tele({ ts, plots: [{ plot: 1, moisture_pct: m, valve: false }] })
    await send('telemetry', dry('2026-12-01T10:00:00+02:00', 30))
    await send('telemetry', dry('2026-12-01T10:00:10+02:00', 29))
    expect(await prisma.alert.count({ where: { type: 'LOW_MOISTURE' } })).toBe(1)
    await prisma.alert.updateMany({ data: { dismissedAt: new Date() } })
    await send('telemetry', dry('2026-12-01T10:00:20+02:00', 28))
    expect(await prisma.alert.count({ where: { type: 'LOW_MOISTURE' } })).toBe(1)
    await send('telemetry', dry('2026-12-01T10:00:30+02:00', 40)) // recovered
    await send('telemetry', dry('2026-12-01T10:00:40+02:00', 30))
    expect(await prisma.alert.count({ where: { type: 'LOW_MOISTURE' } })).toBe(2)
    // Automatic plots water themselves: no alert.
    await prisma.plot.update({ where: { id: farm.plots[0].id }, data: { irrigationMode: 'AUTOMATIC' } })
    await send('telemetry', dry('2026-12-01T10:01:00+02:00', 40))
    await send('telemetry', dry('2026-12-01T10:01:10+02:00', 5))
    expect(await prisma.alert.count({ where: { type: 'LOW_MOISTURE' } })).toBe(2)
  })
})

describe('irrigation runs and command acks', () => {
  const run = (over) => ({ run_id: 'a1b2c3d4e5f6', plot: 2, source: 'manual', target_liters: 1, duration_s: null, schedule_id: null, occurrence: null, cmd_id: null, meta: { user_id: 'u1' }, started_at: '2026-12-01T10:00:00+02:00', ...over })

  it('run_started → RUNNING, run_finished → result, liters, real duration; linked to its own command only', async () => {
    const cmd = await prisma.irrigationCommand.create({ data: { farmId: farm.id, plotId: farm.plots[1].id, type: 'START' } })
    const foreign = await prisma.irrigationCommand.create({ data: { farmId: farm2.id, type: 'START' } })
    await send('event', { type: 'run_started', ...run({ cmd_id: cmd.id }) })
    let row = await prisma.irrigationRun.findFirst()
    expect(row).toMatchObject({ status: 'RUNNING', source: 'MANUAL', plotId: farm.plots[1].id, commandId: cmd.id, targetLiters: 1, meta: { user_id: 'u1' } })
    expect((await prisma.plot.findUnique({ where: { id: farm.plots[1].id } })).valveOpen).toBe(true)

    await send('event', { type: 'run_finished', ...run({ cmd_id: cmd.id }), result: 'done', reason: null, liters: 0.98, ended_at: '2026-12-01T10:01:30+02:00' })
    row = await prisma.irrigationRun.findFirst()
    expect(row).toMatchObject({ status: 'DONE', deliveredLiters: 0.98, durationS: 90 })
    const plot = await prisma.plot.findUnique({ where: { id: farm.plots[1].id } })
    expect(plot.valveOpen).toBe(false)
    expect(plot.lastWateredAt).toEqual(at('2026-12-01T08:01:30Z'))
    expect(await prisma.irrigationRun.count()).toBe(1)

    // Duplicate start after the finish (QoS 1 redelivery) changes nothing; a foreign cmd_id is not linked.
    await send('event', { type: 'run_started', ...run({ cmd_id: cmd.id }) })
    expect((await prisma.irrigationRun.findFirst()).status).toBe('DONE')
    await send('event', { type: 'run_finished', ...run({ run_id: 'other', cmd_id: foreign.id, started_at: null }), result: 'skipped', reason: 'tank_empty', liters: 0, ended_at: TS })
    expect(await prisma.irrigationRun.findFirst({ where: { piRunId: 'other' } })).toMatchObject({ status: 'SKIPPED', commandId: null, startedAt: null, durationS: null })
  })

  it('ack: ACKED or REJECTED with the Pi\'s error; another farm\'s command is untouched; unanswered ones expire', async () => {
    const a = await prisma.irrigationCommand.create({ data: { farmId: farm.id, type: 'START' } })
    const b = await prisma.irrigationCommand.create({ data: { farmId: farm.id, type: 'START' } })
    const foreign = await prisma.irrigationCommand.create({ data: { farmId: farm2.id, type: 'STOP_ALL' } })
    await send('ack', { cmd_id: a.id, type: 'start', ok: true, error: null })
    await send('ack', { cmd_id: b.id, type: 'start', ok: false, error: 'already_queued' })
    await send('ack', { cmd_id: foreign.id, type: 'stop_all', ok: true, error: null })
    expect(await prisma.irrigationCommand.findUnique({ where: { id: a.id } })).toMatchObject({ status: 'ACKED', error: null })
    expect(await prisma.irrigationCommand.findUnique({ where: { id: b.id } })).toMatchObject({ status: 'REJECTED', error: 'already_queued' })
    expect((await prisma.irrigationCommand.findUnique({ where: { id: foreign.id } })).status).toBe('SENT')

    await watchdog(new Date(Date.now() + COMMAND_ACK_TIMEOUT_MS + 1000))
    expect(await prisma.irrigationCommand.findUnique({ where: { id: foreign.id } })).toMatchObject({ status: 'EXPIRED', error: 'no_ack' })
  })
})

describe('automatic cycles (pulses up to the target)', () => {
  const pulse = (n, over = {}) => ({
    run_id: `p${n}`,
    plot: 1,
    source: 'auto',
    target_liters: 0.2,
    duration_s: null,
    schedule_id: null,
    occurrence: null,
    cmd_id: null,
    meta: { user_id: 'u1', cycle_id: 'cy1', pulse: n, trigger: 'auto_now', target_pct: 55, moisture: 30 + 8 * (n - 1) },
    started_at: `2026-12-01T10:0${n}:00+02:00`,
    ...over,
  })
  const done = (n, over) => ({ type: 'run_finished', ...pulse(n, over), result: 'done', reason: null, liters: 0.2, ended_at: `2026-12-01T10:0${n}:10+02:00` })
  const cycleEnd = (over = {}) => ({
    type: 'run_cycle_finished',
    cycle_id: 'cy1',
    plot: 1,
    trigger: 'auto_now',
    cmd_id: null,
    meta: { user_id: 'u1' },
    target_pct: 55,
    moisture_start: 30,
    moisture_end: 56,
    pulses: 3,
    liters: 0.6,
    started_at: '2026-12-01T10:01:00+02:00',
    ended_at: '2026-12-01T10:09:00+02:00',
    result: 'done',
    reason: 'target_reached',
    ...over,
  })

  it('pulses build one cycle (linked to the auto_now command); run_cycle_finished closes it', async () => {
    const cmd = await prisma.irrigationCommand.create({ data: { farmId: farm.id, plotId: farm.plots[0].id, type: 'AUTO_NOW' } })
    await send('event', { type: 'run_started', ...pulse(1, { cmd_id: cmd.id }) })
    let cycle = await prisma.autoCycle.findFirst()
    expect(cycle).toMatchObject({ piCycleId: 'cy1', plotId: farm.plots[0].id, status: 'RUNNING', manual: true, commandId: cmd.id, targetPct: 55, moistureStart: 30 })
    await send('event', done(1, { cmd_id: cmd.id }))
    await send('event', { type: 'run_started', ...pulse(2) })
    await send('event', done(2))
    cycle = await prisma.autoCycle.findFirst()
    expect(cycle).toMatchObject({ status: 'RUNNING', pulses: 2, liters: 0.4 })
    // the plot shows its cycle in progress (also between pulses, while it soaks)
    const asClient = asUser(newApp(), (await login(newApp(), client.email)).token)
    const plots = (await asClient.get(`/api/farms/${farm.id}/plots`)).body.plots
    expect(plots[0].activeCycle).toMatchObject({ kind: 'cycle', status: 'RUNNING', pulses: 2, deliveredLiters: 0.4 })
    expect(plots[1].activeCycle).toBeNull()

    await send('event', done(3))
    await send('event', cycleEnd())
    cycle = await prisma.autoCycle.findFirst()
    expect(cycle).toMatchObject({ status: 'DONE', reason: 'target_reached', pulses: 3, liters: 0.6, moistureStart: 30, moistureEnd: 56 })
    expect(await prisma.irrigationRun.count({ where: { cycleId: cycle.id } })).toBe(3)
    expect((await prisma.irrigationRun.findFirst({ where: { piRunId: 'p2' } })).pulse).toBe(2)

    // History: one entry for the cycle, its pulses under it, next to ordinary runs.
    await send('event', { type: 'run_finished', run_id: 'm1', plot: 1, source: 'manual', target_liters: 1, meta: {}, started_at: '2026-12-01T11:00:00+02:00', ended_at: '2026-12-01T11:01:00+02:00', result: 'done', liters: 1 })
    const runs = (await asClient.get(`/api/farms/${farm.id}/runs`)).body.runs
    expect(runs.map((r) => r.kind)).toEqual(['run', 'cycle'])
    expect(runs[1]).toMatchObject({ source: 'AUTOMATIC', manual: true, status: 'DONE', pulses: 3, deliveredLiters: 0.6, moistureStart: 30, moistureEnd: 56, targetPct: 55, durationS: 480 })
    expect(runs[1].runs.map((r) => r.pulse)).toEqual([1, 2, 3])

    // Reports, CSV and Excel: the cycle is ONE run; the water totals still include every pulse.
    const sum = (await asClient.get(`/api/farms/${farm.id}/reports/summary?days=30`)).body
    expect(sum.runsByStatus).toEqual({ DONE: 2 })
    expect(sum.totalLiters).toBe(1.6)
    const csv = (await asClient.get(`/api/farms/${farm.id}/reports/export?days=30&format=csv`)).text.trim().split(/\r?\n/)
    expect(csv).toHaveLength(3) // header + cycle + manual run
    expect(csv[1]).toContain(',0.6,') // the cycle's total water
    expect(csv[1]).toMatch(/,3,30 → 56$/) // pulses, moisture before → after
    const xlsx = await asClient.get(`/api/farms/${farm.id}/reports/export?days=30&format=xlsx`)
    expect(xlsx.status).toBe(200)
  })

  it('a cycle that ended without pulse events, a duplicate end, a cycle id on the wrong plot, and the alerts', async () => {
    await send('event', cycleEnd({ cycle_id: 'lost', pulses: 1, liters: 0.2, moisture_end: null, result: 'stopped_early', reason: 'device_restart' }))
    expect(await prisma.autoCycle.findFirst({ where: { piCycleId: 'lost' } })).toMatchObject({ status: 'STOPPED_EARLY', reason: 'device_restart', manual: true })
    await send('event', cycleEnd({ cycle_id: 'lost', pulses: 1, liters: 0.2, moisture_end: null, result: 'stopped_early', reason: 'device_restart' }))
    expect(await prisma.autoCycle.count()).toBe(1)

    await send('event', { type: 'run_started', ...pulse(1) })
    await send('event', { type: 'run_started', ...pulse(2, { run_id: 'x', plot: 2 }) }) // same cycle id, another plot
    expect((await prisma.irrigationRun.findFirst({ where: { piRunId: 'x' } })).cycleId).toBeNull()
    await send('event', { type: 'run_started', ...pulse(1, { run_id: 'bad', meta: { cycle_id: 'zz', pulse: 'one' } }) }) // bad meta: an ordinary run
    expect((await prisma.irrigationRun.findFirst({ where: { piRunId: 'bad' } })).cycleId).toBeNull()

    await send('alert', { kind: 'irrigation_failed', plot: 1, run_id: 'cy1', reason: 'moisture_not_rising', message: 'x' })
    await send('alert', { kind: 'irrigation_stopped_early', plot: 1, run_id: 'cy2', reason: 'max_pulses', message: 'x' })
    const alerts = await prisma.alert.findMany({ orderBy: { createdAt: 'asc' } })
    expect(alerts.map((a) => [a.type, a.params.reason])).toEqual([['IRRIGATION_FAILED', 'moisture_not_rising'], ['IRRIGATION_STOPPED_EARLY', 'max_pulses']])
  })
})

describe('alerts', () => {
  it('maps the Pi\'s kinds, stores each run\'s alert once, and skips a user\'s own stop', async () => {
    const msg = { kind: 'irrigation_failed', plot: 1, run_id: 'r1', reason: 'no_flow', message: 'Irrigation of plot 1 failed (no_flow)' }
    await send('alert', msg)
    await send('alert', msg) // redelivered
    await send('alert', { kind: 'irrigation_stopped_early', plot: 1, run_id: 'r2', reason: 'user_stop' })
    await send('alert', { kind: 'tank_low', message: 'Tank level low (8%)' })
    await send('alert', { kind: 'tank_low', message: 'Tank level low (7%)' }) // still open: not repeated
    const alerts = await prisma.alert.findMany({ orderBy: { createdAt: 'asc' } })
    expect(alerts.map((a) => [a.type, a.severity])).toEqual([
      ['IRRIGATION_FAILED', 'CRITICAL'],
      ['TANK_LOW', 'CRITICAL'],
    ])
    expect(alerts[0]).toMatchObject({ plotId: farm.plots[0].id, params: { reason: 'no_flow', runId: 'r1' } })
  })

  it('important alerts are emailed to the farm\'s people who can see them and turned email on', async () => {
    const off = await createUser('MEMBER', { farmId: farm.id, plotAccess: [{ plotId: farm.plots[0].id }], notificationPrefs: { email: false, inApp: true, weeklyReport: false } })
    await send('alert', { kind: 'irrigation_failed', plot: 1, run_id: 'r1', reason: 'no_flow' })
    await send('alert', { kind: 'irrigation_failed', plot: 2, run_id: 'r2', reason: 'no_flow' }) // member can't see plot 2
    await send('alert', { kind: 'sensor_fault', plot: 1 }) // not an emailed type
    await vi.waitFor(() => expect(testOutbox).toHaveLength(3))
    const to = testOutbox.map((m) => m.to).sort()
    expect(to).toEqual([client.email, client.email, member.email].sort())
    expect(to).not.toContain(off.email)
    expect(to).not.toContain(other.email)
    expect(testOutbox[0].subject).toContain('الري ما اشتغلش في Plot')
    expect(testOutbox[0].text).toContain('المية ما نزلتش.')
  })
})

describe('controller health', () => {
  it('silent for 90 s → offline, parts offline, one alert; any message → online again', async () => {
    await send('telemetry', tele())
    await watchdog(new Date(Date.now() + OFFLINE_AFTER_MS - 5000))
    expect((await prisma.controller.findUnique({ where: { id: controller.id } })).status).toBe('ONLINE')
    await watchdog(new Date(Date.now() + OFFLINE_AFTER_MS + 5000))
    await watchdog(new Date(Date.now() + OFFLINE_AFTER_MS + 20000))
    expect((await prisma.controller.findUnique({ where: { id: controller.id } })).status).toBe('OFFLINE')
    expect(await prisma.device.count({ where: { farmId: farm.id, status: { not: 'OFFLINE' } } })).toBe(0)
    expect(await prisma.alert.count({ where: { type: 'CONTROLLER_OFFLINE', farmId: farm.id } })).toBe(1)
    expect((await prisma.farm.findUnique({ where: { id: farm.id } })).pumpOn).toBe(false)

    await send('heartbeat', { uptime_s: 100 })
    expect((await prisma.controller.findUnique({ where: { id: controller.id } })).status).toBe('ONLINE')
  })

  it('status messages: the Last Will (no ts) and a clean shutdown mark it offline; version is kept', async () => {
    await handleDeviceMessage(controller.deviceId, 'status', { state: 'offline', reason: 'lost' })
    expect((await prisma.controller.findUnique({ where: { id: controller.id } })).status).toBe('OFFLINE')
    await send('status', { state: 'online', version: '1.2.0', simulated: true, plots: 6 }, { retained: true })
    expect(await prisma.controller.findUnique({ where: { id: controller.id } })).toMatchObject({ status: 'ONLINE', version: '1.2.0', simulated: true })
    await send('status', { state: 'offline', reason: 'shutdown' })
    expect(await prisma.alert.count({ where: { type: 'CONTROLLER_OFFLINE' } })).toBe(1) // still open: not repeated
  })
})

describe('live events (SSE)', () => {
  // Reads the stream of one user until `count` events (other than "ready") arrived or the time is up.
  async function listen(user, run, { count = 1, ms = 1500 } = {}) {
    const app = newApp()
    const server = app.listen(0)
    const { token } = await login(app, user.email)
    const ctrl = new AbortController()
    const res = await fetch(`http://localhost:${server.address().port}/api/events`, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal })
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    const reader = res.body.getReader()
    const events = []
    let text = ''
    await reader.read() // "ready"
    await run()
    const deadline = Date.now() + ms
    while (events.length < count && Date.now() < deadline) {
      const chunk = await Promise.race([reader.read(), new Promise((r) => setTimeout(() => r({ timeout: true }), deadline - Date.now()))])
      if (chunk.timeout || chunk.done) break
      text += new TextDecoder().decode(chunk.value)
      const parts = text.split('\n\n')
      text = parts.pop()
      for (const p of parts) {
        const type = /^event: (.+)$/m.exec(p)?.[1]
        const data = /^data: (.+)$/m.exec(p)?.[1]
        if (type) events.push({ type, data: JSON.parse(data) })
      }
    }
    ctrl.abort()
    server.close()
    return events
  }

  it('needs a valid token', async () => {
    expect((await request(newApp()).get('/api/events')).status).toBe(401)
  })

  it('a user gets notices of their farm, and of plots they can see only', async () => {
    const plot2Run = () => send('event', { type: 'run_started', run_id: 'x1', plot: 2, source: 'manual', started_at: TS })
    const clientEvents = await listen(client, plot2Run)
    expect(clientEvents[0]).toMatchObject({ type: 'run', data: { farmId: farm.id, plotId: farm.plots[1].id, status: 'RUNNING' } })

    expect(await listen(member, () => send('event', { type: 'run_started', run_id: 'x2', plot: 2, source: 'manual', started_at: TS }))).toEqual([])
    const memberEvents = await listen(member, () => send('telemetry', tele()))
    expect(memberEvents.map((e) => e.type)).toEqual(['telemetry'])
    expect(await listen(other, () => send('telemetry', tele({ ts: '2026-12-01T10:05:00+02:00' })))).toEqual([])
  })

  it('a new alert carries the alert for the pop-up, unless in-app alerts are off', async () => {
    const events = await listen(client, () => send('alert', { kind: 'tank_low' }))
    expect(events[0]).toMatchObject({ type: 'alert', data: { alert: { type: 'TANK_LOW', severity: 'CRITICAL' } } })
    await prisma.user.update({ where: { id: client.id }, data: { notificationPrefs: { email: true, inApp: false, weeklyReport: false } } })
    await prisma.alert.updateMany({ data: { dismissedAt: new Date() } })
    const quiet = await listen(client, () => send('alert', { kind: 'tank_low' }))
    expect(quiet[0]).toMatchObject({ type: 'alert', data: { quiet: true } })
    expect(quiet[0].data.alert).toBeUndefined()
  })

  it('a rejected command reaches its issuer with the Pi\'s reason', async () => {
    const as = asUser(newApp(), (await login(newApp(), client.email)).token)
    await prisma.controller.update({ where: { id: controller.id }, data: { status: 'ONLINE' } })
    const { command } = (await as.post(`/api/plots/${farm.plots[0].id}/irrigation/start`, { liters: 1 })).body
    const events = await listen(client, () => send('ack', { cmd_id: command.id, type: 'start', ok: false, error: 'already_queued' }))
    expect(events[0]).toMatchObject({ type: 'command', data: { commandId: command.id, status: 'REJECTED', error: 'already_queued', issuedById: client.id } })
  })
})
