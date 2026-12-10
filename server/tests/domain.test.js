import { beforeEach, describe, expect, it } from 'vitest'
import {
  asUser,
  createController,
  createFarm,
  createUser,
  deviceOutbox,
  lastPublished,
  login,
  newApp,
  prisma,
  request,
  resetDb,
} from './helpers.js'

// Step 3: farms, plots, controllers, devices, irrigation commands, schedules,
// alerts, reports and the audit log — permissions per role and per plot,
// tenant isolation, validation, and the exact MQTT payloads (pi/docs/MQTT.md).

let app, farmA, farmB, ctlA, owner, admin, clientA, clientB, memberA, memberNoAccess
let as, p1, p2, p3

beforeEach(async () => {
  await resetDb()
  app = newApp()
  farmA = await createFarm('A')
  farmB = await createFarm('B')
  ;[p1, p2, p3] = farmA.plots
  ctlA = await createController(farmA.id)
  owner = await createUser('OWNER')
  admin = await createUser('ADMIN')
  clientA = await createUser('CLIENT', { farmId: farmA.id })
  clientB = await createUser('CLIENT', { farmId: farmB.id })
  // memberA: plot 1 full control, plot 2 view + edit, plot 3 nothing.
  memberA = await createUser('MEMBER', {
    farmId: farmA.id,
    plotAccess: [
      { plotId: p1.id, viewReports: true, controlIrrigation: true, editPlots: false },
      { plotId: p2.id, viewReports: false, controlIrrigation: false, editPlots: true },
    ],
  })
  memberNoAccess = await createUser('MEMBER', { farmId: farmA.id })
  as = {}
  for (const [k, u] of Object.entries({ owner, admin, clientA, clientB, memberA, memberNoAccess })) {
    as[k] = asUser(app, (await login(app, u.email)).token)
  }
})

const topic = (kind, deviceId = ctlA.deviceId) => `sf/${deviceId}/${kind}`

describe('authentication and unknown paths', () => {
  it('every domain path needs a token; unknown API paths are 404', async () => {
    for (const url of [
      '/api/farms',
      `/api/farms/${farmA.id}/plots`,
      `/api/plots/${p1.id}`,
      `/api/farms/${farmA.id}/devices`,
      `/api/farms/${farmA.id}/alerts`,
      `/api/farms/${farmA.id}/schedules`,
      `/api/farms/${farmA.id}/reports/summary`,
      '/api/controllers',
      '/api/audit',
    ]) {
      expect((await request(app).get(url)).status, url).toBe(401)
    }
    expect((await request(app).post(`/api/plots/${p1.id}/irrigation/start`).send({})).status).toBe(401)
    expect((await request(app).get('/api/nope')).status).toBe(404)
  })
})

describe('farms', () => {
  it('staff see all farms; a Client or Member only their own; others are 404', async () => {
    expect((await as.admin.get('/api/farms')).body.farms).toHaveLength(2)
    const mine = (await as.memberA.get('/api/farms')).body.farms
    expect(mine.map((f) => f.id)).toEqual([farmA.id])
    expect((await as.clientA.get(`/api/farms/${farmB.id}`)).status).toBe(404)
    expect((await as.memberA.get(`/api/farms/${farmB.id}`)).status).toBe(404)
  })

  it('controller details only with device access; status for everyone', async () => {
    const forMember = (await as.memberA.get(`/api/farms/${farmA.id}`)).body.farm.controller
    expect(forMember).toEqual({ status: 'ONLINE', lastSeenAt: null })
    const forClient = (await as.clientA.get(`/api/farms/${farmA.id}`)).body.farm.controller
    expect(forClient.deviceId).toBe(ctlA.deviceId)
    expect(JSON.stringify(forClient)).not.toContain('secret')
  })

  it('only staff create and delete farms', async () => {
    expect((await as.clientA.post('/api/farms', { name: 'X' })).status).toBe(403)
    const res = await as.admin.post('/api/farms', { name: 'New farm', maxRunS: 120 })
    expect(res.status).toBe(201)
    expect(res.body.farm.timezone).toBe('Africa/Cairo')
    expect((await as.admin.post('/api/farms', { name: 'X', timezone: 'Mars/Base' })).status).toBe(400)
    expect((await as.clientA.delete(`/api/farms/${farmA.id}`)).status).toBe(403)
  })

  it('the Client sets the max run time; it goes to the Pi in the retained config', async () => {
    const res = await as.clientA.patch(`/api/farms/${farmA.id}`, { maxRunS: 120 })
    expect(res.status).toBe(200)
    const msg = lastPublished(topic('config'))
    expect(msg.retain).toBe(true)
    expect(msg.payload.max_run_s).toBe(120)
    expect((await as.clientA.patch(`/api/farms/${farmA.id}`, { maxRunS: 5 })).status).toBe(400)
    // Enabling/disabling and the time zone are staff decisions; Members can't change settings.
    expect((await as.clientA.patch(`/api/farms/${farmA.id}`, { active: false })).status).toBe(403)
    expect((await as.memberA.patch(`/api/farms/${farmA.id}`, { name: 'Mine' })).status).toBe(403)
    expect((await as.clientB.patch(`/api/farms/${farmA.id}`, { name: 'Mine' })).status).toBe(404)
    const entry = await prisma.auditLog.findFirst({ where: { action: 'farm.update' } })
    expect(entry.details.changes.maxRunS).toEqual({ from: 300, to: 120 })
  })

  it('automatic-mode pulse settings: Client and staff, validated, sent in the config', async () => {
    const res = await as.clientA.patch(`/api/farms/${farmA.id}`, { autoPulseLiters: 0.3, autoSoakMin: 2, autoMaxPulses: 6, autoMaxCycleLiters: 1.5 })
    expect(res.status).toBe(200)
    expect(res.body.farm).toMatchObject({ autoPulseLiters: 0.3, autoSoakMin: 2, autoMaxPulses: 6, autoMaxCycleLiters: 1.5 })
    expect(lastPublished(topic('config')).payload).toMatchObject({ pulse_liters: 0.3, soak_min: 2, max_pulses: 6, max_cycle_liters: 1.5 })
    expect((await as.owner.patch(`/api/farms/${farmA.id}`, { autoMaxPulses: 8 })).status).toBe(200)
    expect((await as.memberA.patch(`/api/farms/${farmA.id}`, { autoMaxPulses: 3 })).status).toBe(403)
    for (const bad of [{ autoPulseLiters: 0 }, { autoSoakMin: 0.1 }, { autoMaxPulses: 0 }, { autoMaxPulses: 2.5 }, { autoMaxCycleLiters: 500 }]) {
      expect((await as.clientA.patch(`/api/farms/${farmA.id}`, bad)).status).toBe(400)
    }
    const small = await as.clientA.patch(`/api/farms/${farmA.id}`, { autoMaxCycleLiters: 0.2 }) // below the 0.3 L pulse
    expect(small.status).toBe(400)
    expect(small.body.error.code).toBe('CYCLE_LITERS_BELOW_PULSE')
  })

  it('deleting a farm keeps its accounts (unlinked) and clears its controller', async () => {
    expect((await as.owner.delete(`/api/farms/${farmA.id}`)).status).toBe(204)
    expect((await prisma.user.findUnique({ where: { id: clientA.id } })).farmId).toBeNull()
    expect((await prisma.controller.findUnique({ where: { id: ctlA.id } })).farmId).toBeNull()
    expect(lastPublished(topic('schedules')).payload).toEqual([])
    expect(lastPublished(topic('config')).payload).toEqual({})
  })

  it('a disabled farm is invisible to its Client and Members', async () => {
    await as.admin.patch(`/api/farms/${farmA.id}`, { active: false })
    expect((await as.clientA.get('/api/farms')).body.farms).toEqual([])
    expect((await as.memberA.get(`/api/farms/${farmA.id}/plots`)).status).toBe(404)
  })
})

describe('plots', () => {
  it('a Member sees only plots they have access to, with their permissions', async () => {
    const plots = (await as.memberA.get(`/api/farms/${farmA.id}/plots`)).body.plots
    expect(plots.map((p) => p.channel)).toEqual([1, 2])
    expect(plots[0].permissions).toEqual({ viewReports: true, controlIrrigation: true, editPlots: false })
    expect((await as.memberA.get(`/api/plots/${p3.id}`)).status).toBe(404)
    expect((await as.memberNoAccess.get(`/api/farms/${farmA.id}/plots`)).body.plots).toEqual([])
    const all = (await as.clientA.get(`/api/farms/${farmA.id}/plots`)).body.plots
    expect(all.every((p) => p.permissions.editPlots && p.permissions.controlIrrigation)).toBe(true)
  })

  it('editPlots lets a Member change name, crop and threshold only', async () => {
    const ok = await as.memberA.patch(`/api/plots/${p2.id}`, { name: 'Basil', crop: 'Herbs', moistureThreshold: 40, moistureTarget: 60 })
    expect(ok.status).toBe(200)
    expect(lastPublished(topic('config')).payload.plots.find((p) => p.plot === 2)).toMatchObject({ start_below_pct: 40, target_pct: 60 })
    expect((await as.memberA.patch(`/api/plots/${p2.id}`, { channel: 5 })).status).toBe(403)
    expect((await as.memberA.patch(`/api/plots/${p1.id}`, { name: 'X' })).status).toBe(403) // no editPlots on plot 1
    expect((await as.clientA.patch(`/api/plots/${p1.id}`, { crop: 'Beans' })).status).toBe(200)
    expect((await as.clientA.patch(`/api/plots/${p1.id}`, { icon: 'leaf' })).status).toBe(403)
    expect((await as.clientB.patch(`/api/plots/${p1.id}`, { crop: 'Beans' })).status).toBe(404)
    expect((await as.clientA.patch(`/api/plots/${p1.id}`, { moistureThreshold: 101 })).status).toBe(400)
  })

  it('start-below and target: both 5..95 and start-below < target, whichever changes', async () => {
    for (const bad of [{ moistureThreshold: 4 }, { moistureTarget: 96 }, { moistureThreshold: 55 }, { moistureTarget: 35 }, { moistureThreshold: 50, moistureTarget: 40 }]) {
      const res = await as.clientA.patch(`/api/plots/${p1.id}`, bad)
      expect(res.status).toBe(400)
    }
    expect((await as.clientA.patch(`/api/plots/${p1.id}`, { moistureTarget: 35 })).body.error.code).toBe('TARGET_NOT_ABOVE_START')
    expect((await as.clientA.patch(`/api/plots/${p1.id}`, { moistureThreshold: 60, moistureTarget: 80 })).status).toBe(200)
    // with the mode (controlIrrigation)
    const res = await as.memberA.put(`/api/plots/${p1.id}/mode`, { irrigationMode: 'AUTOMATIC', moistureThreshold: 30, moistureTarget: 50 })
    expect(res.status).toBe(200)
    expect(res.body.plot).toMatchObject({ moistureThreshold: 30, moistureTarget: 50, activeCycle: null })
    expect((await as.memberA.put(`/api/plots/${p1.id}/mode`, { irrigationMode: 'AUTOMATIC', moistureTarget: 30 })).status).toBe(400)
  })

  it('only staff add and delete plots; channels are unique per farm', async () => {
    expect((await as.clientA.post(`/api/farms/${farmA.id}/plots`, { channel: 4, name: 'P4', crop: 'Corn' })).status).toBe(403)
    expect((await as.admin.post(`/api/farms/${farmA.id}/plots`, { channel: 1, name: 'P', crop: 'C' })).status).toBe(409)
    const res = await as.admin.post(`/api/farms/${farmA.id}/plots`, { channel: 4, name: 'P4', crop: 'Corn' })
    expect(res.status).toBe(201)
    expect(lastPublished(topic('config')).payload.plots.map((p) => p.plot)).toEqual([1, 2, 3, 4])
    expect((await as.clientA.delete(`/api/plots/${res.body.plot.id}`)).status).toBe(403)
    expect((await as.admin.delete(`/api/plots/${res.body.plot.id}`)).status).toBe(204)
  })

  it('irrigation mode needs controlIrrigation; the Pi gets manual/auto', async () => {
    expect((await as.memberA.put(`/api/plots/${p2.id}/mode`, { irrigationMode: 'AUTOMATIC' })).status).toBe(403)
    const res = await as.memberA.put(`/api/plots/${p1.id}/mode`, { irrigationMode: 'AUTOMATIC' })
    expect(res.status).toBe(200)
    expect(lastPublished(topic('config')).payload).toEqual({
      max_run_s: 300,
      pulse_liters: 0.2,
      soak_min: 3,
      max_pulses: 10,
      max_cycle_liters: 2,
      plots: [
        { plot: 1, mode: 'auto', start_below_pct: 35, target_pct: 55 },
        { plot: 2, mode: 'manual', start_below_pct: 35, target_pct: 55 },
        { plot: 3, mode: 'manual', start_below_pct: 35, target_pct: 55 },
      ],
    })
    expect(await prisma.auditLog.count({ where: { action: 'plot.mode.update', actorId: memberA.id } })).toBe(1)
  })
})

describe('controllers and devices', () => {
  it('staff only; the secret is shown once and never stored in plain text', async () => {
    expect((await as.clientA.get('/api/controllers')).status).toBe(403)
    const res = await as.admin.post('/api/controllers', { deviceId: 'Pi-Farm-B', farmId: farmB.id })
    expect(res.status).toBe(201)
    expect(res.body.controller.deviceId).toBe('pi-farm-b')
    expect(res.body.secret).toMatch(/^[\w-]{40,}$/)
    const row = await prisma.controller.findUnique({ where: { deviceId: 'pi-farm-b' } })
    expect(row.secretHash).not.toContain(res.body.secret)
    const list = await as.admin.get('/api/controllers')
    expect(JSON.stringify(list.body)).not.toContain(res.body.secret)
    expect(JSON.stringify(list.body)).not.toContain('secretHash')
    // Linked on creation: the farm's config and schedules are sent.
    expect(lastPublished('sf/pi-farm-b/config')).toBeDefined()
    expect(lastPublished('sf/pi-farm-b/schedules').payload).toEqual([])
  })

  it('rejects unsafe device ids and a second controller on one farm', async () => {
    for (const deviceId of ['server', 'a/b', 'x+', '#', 'ab']) {
      expect((await as.admin.post('/api/controllers', { deviceId })).status, deviceId).toBe(400)
    }
    expect((await as.admin.post('/api/controllers', { deviceId: 'dev-new', farmId: farmA.id })).status).toBe(409)
  })

  it('moving a controller clears the old farm from it and sends the new one', async () => {
    const res = await as.admin.patch(`/api/controllers/${ctlA.id}`, { farmId: null })
    expect(res.status).toBe(200)
    expect(lastPublished(topic('schedules')).payload).toEqual([])
    deviceOutbox.length = 0
    await as.admin.patch(`/api/controllers/${ctlA.id}`, { farmId: farmB.id })
    expect(lastPublished(topic('config')).payload.plots).toHaveLength(3)
    expect(await prisma.auditLog.count({ where: { action: 'controller.link' } })).toBe(2)
  })

  it('devices: seen with viewDevices, managed by staff only', async () => {
    const created = await as.admin.post(`/api/farms/${farmA.id}/devices`, { name: 'Valve 1', type: 'ACTUATOR', key: 'valve-1', plotId: p1.id })
    expect(created.status).toBe(201)
    expect(created.body.device.controllerId).toBe(ctlA.id)
    expect((await as.admin.post(`/api/farms/${farmA.id}/devices`, { name: 'V', type: 'ACTUATOR', key: 'valve-1' })).status).toBe(409)
    expect((await as.admin.post(`/api/farms/${farmB.id}/devices`, { name: 'V', type: 'ACTUATOR', key: 'v', plotId: p1.id })).status).toBe(400)
    expect((await as.memberA.get(`/api/farms/${farmA.id}/devices`)).status).toBe(403)
    await prisma.user.update({ where: { id: memberA.id }, data: { viewDevices: true } })
    expect((await as.memberA.get(`/api/farms/${farmA.id}/devices`)).body.devices).toHaveLength(1)
    expect((await as.clientA.patch(`/api/devices/${created.body.device.id}`, { name: 'X' })).status).toBe(403)
    expect((await as.clientB.get(`/api/farms/${farmA.id}/devices`)).status).toBe(404)
  })
})

describe('irrigation commands', () => {
  it('start with liters: exact MQTT payload, recorded and audited', async () => {
    const res = await as.memberA.post(`/api/plots/${p1.id}/irrigation/start`, { liters: 1.5 })
    expect(res.status).toBe(202)
    const msg = lastPublished(topic('cmd'))
    expect(msg.retain).toBe(false)
    expect(msg.payload).toEqual({ cmd_id: res.body.command.id, type: 'start', plot: 1, liters: 1.5, meta: { user_id: memberA.id } })
    expect(res.body.command.status).toBe('SENT')
    const entry = await prisma.auditLog.findFirst({ where: { action: 'irrigation.start' } })
    expect(entry.actorId).toBe(memberA.id)
    expect(entry.details).toMatchObject({ commandId: res.body.command.id, plot: 1, liters: 1.5 })
  })

  it('timed start: duration up to the farm max run time', async () => {
    await prisma.farm.update({ where: { id: farmA.id }, data: { maxRunS: 120 } })
    const ok = await as.clientA.post(`/api/plots/${p2.id}/irrigation/start`, { durationS: 120 })
    expect(ok.status).toBe(202)
    expect(lastPublished(topic('cmd')).payload).toMatchObject({ type: 'start', plot: 2, duration_s: 120 })
    const tooLong = await as.clientA.post(`/api/plots/${p2.id}/irrigation/start`, { durationS: 121 })
    expect(tooLong.status).toBe(400)
    expect(tooLong.body.error.code).toBe('DURATION_TOO_LONG')
    expect((await as.clientA.post(`/api/plots/${p2.id}/irrigation/start`, { durationS: 10, liters: 1 })).status).toBe(400)
    expect((await as.clientA.post(`/api/plots/${p2.id}/irrigation/start`, { liters: 101 })).status).toBe(400)
    expect((await as.clientA.post(`/api/plots/${p2.id}/irrigation/start`, { liters: 0 })).status).toBe(400)
  })

  it('auto-now: only on a plot in automatic mode; exact payload; same permission as start', async () => {
    const notAuto = await as.memberA.post(`/api/plots/${p1.id}/irrigation/auto-now`)
    expect(notAuto.status).toBe(409)
    expect(notAuto.body.error.code).toBe('NOT_AUTOMATIC')
    await prisma.plot.updateMany({ where: { farmId: farmA.id }, data: { irrigationMode: 'AUTOMATIC' } })
    const res = await as.memberA.post(`/api/plots/${p1.id}/irrigation/auto-now`)
    expect(res.status).toBe(202)
    expect(res.body.command.type).toBe('AUTO_NOW')
    expect(lastPublished(topic('cmd')).payload).toEqual({ cmd_id: res.body.command.id, type: 'auto_now', plot: 1, meta: { user_id: memberA.id } })
    expect(await prisma.auditLog.count({ where: { action: 'irrigation.auto_now', actorId: memberA.id } })).toBe(1)
    expect((await as.memberA.post(`/api/plots/${p2.id}/irrigation/auto-now`)).status).toBe(403) // no controlIrrigation
    expect((await as.clientB.post(`/api/plots/${p1.id}/irrigation/auto-now`)).status).toBe(404)
    await prisma.controller.update({ where: { id: ctlA.id }, data: { status: 'OFFLINE' } })
    expect((await as.clientA.post(`/api/plots/${p1.id}/irrigation/auto-now`)).status).toBe(409)
  })

  it('per-plot permission and tenant isolation', async () => {
    expect((await as.memberA.post(`/api/plots/${p2.id}/irrigation/start`, {})).status).toBe(403)
    expect((await as.memberA.post(`/api/plots/${p3.id}/irrigation/start`, {})).status).toBe(404)
    expect((await as.clientB.post(`/api/plots/${p1.id}/irrigation/start`, {})).status).toBe(404)
    expect((await as.memberA.post(`/api/farms/${farmA.id}/irrigation/stop-all`)).status).toBe(403)
    expect((await as.clientB.post(`/api/farms/${farmA.id}/irrigation/stop-all`)).status).toBe(404)
    expect(deviceOutbox.filter((m) => m.topic.endsWith('/cmd'))).toHaveLength(0)
  })

  it('start needs an online controller; stop is always sent', async () => {
    await prisma.controller.update({ where: { id: ctlA.id }, data: { status: 'OFFLINE' } })
    const res = await as.clientA.post(`/api/plots/${p1.id}/irrigation/start`, {})
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONTROLLER_OFFLINE')
    expect((await as.clientA.post(`/api/plots/${p1.id}/irrigation/stop`)).status).toBe(202)
    expect(lastPublished(topic('cmd')).payload).toMatchObject({ type: 'stop', plot: 1 })
    expect((await as.clientA.post(`/api/farms/${farmA.id}/irrigation/stop-all`)).status).toBe(202)
    expect(lastPublished(topic('cmd')).payload).toEqual({ cmd_id: expect.any(String), type: 'stop_all' })
    expect((await as.admin.post(`/api/farms/${farmB.id}/irrigation/stop-all`)).body.error.code).toBe('NO_CONTROLLER')
  })
})

describe('scheduled irrigation', () => {
  const weekly = (plotId) => ({ plotId, startTime: '18:00', liters: 1, repeat: 'WEEKLY', weekdays: [4, 0, 2] })

  it('create → the full retained list goes to the Pi in the MQTT.md shape', async () => {
    const res = await as.memberA.post(`/api/farms/${farmA.id}/schedules`, weekly(p1.id))
    expect(res.status).toBe(201)
    expect(res.body.schedule.weekdays).toEqual([0, 2, 4])
    expect(res.body.schedule.nextRunAt).toBeTruthy()
    const msg = lastPublished(topic('schedules'))
    expect(msg.retain).toBe(true)
    expect(msg.payload).toEqual([
      { id: res.body.schedule.id, plot: 1, time: '18:00', liters: 1, repeat: 'weekly', weekdays: [0, 2, 4], start_date: null, end_date: null, paused: false },
    ])
  })

  it('same permission as controlIrrigation, per plot', async () => {
    expect((await as.memberA.post(`/api/farms/${farmA.id}/schedules`, weekly(p2.id))).status).toBe(403)
    expect((await as.memberA.post(`/api/farms/${farmA.id}/schedules`, weekly(p3.id))).status).toBe(400)
    expect((await as.clientB.post(`/api/farms/${farmA.id}/schedules`, weekly(p1.id))).status).toBe(404)
    expect((await as.clientA.post(`/api/farms/${farmB.id}/schedules`, weekly(p1.id))).status).toBe(404)
    const other = await as.clientA.post(`/api/farms/${farmA.id}/schedules`, weekly(p3.id))
    expect(other.status).toBe(201)
    // The Member doesn't see or touch schedules of plots they can't control.
    expect((await as.memberA.get(`/api/farms/${farmA.id}/schedules`)).body.schedules).toEqual([])
    expect((await as.memberA.patch(`/api/schedules/${other.body.schedule.id}`, { paused: true })).status).toBe(404)
    expect((await as.memberA.delete(`/api/schedules/${other.body.schedule.id}`)).status).toBe(404)
  })

  it('validates the repeat rules and dates', async () => {
    const post = (b) => as.clientA.post(`/api/farms/${farmA.id}/schedules`, { plotId: p1.id, startTime: '06:30', liters: 1, ...b })
    expect((await post({ repeat: 'ONCE' })).body.error.code).toBe('DATE_REQUIRED')
    expect((await post({ repeat: 'ONCE', onceDate: '2020-01-01' })).body.error.code).toBe('SCHEDULE_IN_PAST')
    expect((await post({ repeat: 'WEEKLY' })).body.error.code).toBe('WEEKDAYS_REQUIRED')
    expect((await post({ repeat: 'WEEKLY', weekdays: [1, 1] })).body.error.code).toBe('DUPLICATE_WEEKDAY')
    expect((await post({ repeat: 'DAILY', weekdays: [1] })).body.error.code).toBe('FIELD_NOT_ALLOWED_FOR_REPEAT')
    expect((await post({ repeat: 'DAILY', startDate: '2030-02-01', endDate: '2030-01-01' })).body.error.code).toBe('END_BEFORE_START')
    expect((await post({ repeat: 'DAILY', startTime: '24:00' })).status).toBe(400)
    expect((await post({ repeat: 'DAILY', liters: 0 })).status).toBe(400)
    expect((await post({ repeat: 'DAILY', weekdays: [7] })).status).toBe(400)
    const ok = await post({ repeat: 'ONCE', onceDate: '2030-06-01' })
    expect(ok.status).toBe(201)
    expect(lastPublished(topic('schedules')).payload[0]).toEqual({
      id: ok.body.schedule.id, plot: 1, time: '06:30', liters: 1, repeat: 'once', date: '2030-06-01', paused: false,
    })
  })

  it('pause / resume / change repeat / delete keep the Pi in sync and are audited', async () => {
    const { schedule } = (await as.clientA.post(`/api/farms/${farmA.id}/schedules`, weekly(p1.id))).body
    const paused = await as.clientA.patch(`/api/schedules/${schedule.id}`, { paused: true })
    expect(paused.body.schedule.nextRunAt).toBeNull()
    expect(lastPublished(topic('schedules')).payload[0].paused).toBe(true)
    await as.clientA.patch(`/api/schedules/${schedule.id}`, { paused: false })
    // Switching to daily drops the weekdays that no longer apply.
    const daily = await as.clientA.patch(`/api/schedules/${schedule.id}`, { repeat: 'DAILY' })
    expect(daily.body.schedule).toMatchObject({ repeat: 'DAILY', weekdays: [] })
    expect(lastPublished(topic('schedules')).payload[0]).not.toHaveProperty('weekdays')
    expect((await as.clientA.delete(`/api/schedules/${schedule.id}`)).status).toBe(204)
    expect(lastPublished(topic('schedules')).payload).toEqual([])
    const actions = (await prisma.auditLog.findMany({ where: { entityId: schedule.id }, orderBy: { id: 'asc' } })).map((e) => e.action)
    expect(actions).toEqual(['schedule.create', 'schedule.pause', 'schedule.resume', 'schedule.update', 'schedule.delete'])
  })
})

describe('alerts', () => {
  it('Members see farm-wide alerts and alerts of their plots; dismissing follows control rights', async () => {
    const tank = await prisma.alert.create({ data: { farmId: farmA.id, type: 'TANK_LOW', severity: 'WARNING' } })
    const a1 = await prisma.alert.create({ data: { farmId: farmA.id, plotId: p1.id, type: 'IRRIGATION_FAILED', severity: 'CRITICAL' } })
    await prisma.alert.create({ data: { farmId: farmA.id, plotId: p3.id, type: 'SENSOR_FAULT', severity: 'WARNING' } })
    await prisma.alert.create({ data: { farmId: farmB.id, type: 'TANK_LOW', severity: 'WARNING' } })

    const seen = (await as.memberA.get(`/api/farms/${farmA.id}/alerts`)).body.alerts.map((a) => a.id).sort()
    expect(seen).toEqual([tank.id, a1.id].sort())
    expect((await as.clientA.get(`/api/farms/${farmA.id}/alerts`)).body.alerts).toHaveLength(3)

    expect((await as.memberA.post(`/api/alerts/${tank.id}/dismiss`)).status).toBe(403)
    expect((await as.memberA.post(`/api/alerts/${a1.id}/dismiss`)).status).toBe(200)
    expect((await as.clientB.post(`/api/alerts/${tank.id}/dismiss`)).status).toBe(404)
    expect((await as.clientA.post(`/api/alerts/${tank.id}/dismiss`)).body.alert.dismissedAt).toBeTruthy()
    expect((await as.clientA.get(`/api/farms/${farmA.id}/alerts`)).body.alerts).toHaveLength(1)
    expect((await as.clientA.get(`/api/farms/${farmA.id}/alerts?status=dismissed`)).body.alerts).toHaveLength(2)
  })
})

describe('reports', () => {
  beforeEach(async () => {
    const run = (plotId, startedAt, deliveredLiters, status = 'DONE') =>
      prisma.irrigationRun.create({
        data: { farmId: farmA.id, plotId, piRunId: `${plotId}-${startedAt}`, source: 'MANUAL', status, deliveredLiters, startedAt: new Date(startedAt), createdAt: new Date(startedAt) },
      })
    const now = Date.now()
    const h = 3600 * 1000
    await run(p1.id, now - 2 * h, 1.5)
    await run(p1.id, now - 3 * h, 0.5, 'STOPPED_EARLY')
    await run(p2.id, now - 2 * h, 2)
    await run(p3.id, now - 2 * h, 4)
    await run(p1.id, now - 40 * 24 * h, 9) // outside every period
  })

  it('summary: water per local day and per plot, runs by status', async () => {
    const res = await as.clientA.get(`/api/farms/${farmA.id}/reports/summary?days=7`)
    expect(res.status).toBe(200)
    expect(res.body.daily).toHaveLength(7)
    expect(res.body.totalLiters).toBe(8)
    expect(res.body.runsByStatus).toEqual({ DONE: 3, STOPPED_EARLY: 1 })
    expect(res.body.byPlot.find((p) => p.plotId === p1.id).liters).toBe(2)
    expect((await as.clientA.get(`/api/farms/${farmA.id}/reports/summary?days=10`)).status).toBe(400)
  })

  it('a run just after local midnight counts on the new local day (DB session in UTC)', async () => {
    // 23:33Z on Dec 9 is 01:33 on Dec 10 in Cairo.
    await prisma.irrigationRun.deleteMany() // only this run, whatever the real time is
    await prisma.irrigationRun.create({
      data: { farmId: farmA.id, plotId: p1.id, piRunId: 'midnight', source: 'MANUAL', status: 'DONE', deliveredLiters: 3, startedAt: new Date('2026-12-09T23:33:26Z'), createdAt: new Date('2026-12-09T23:33:26Z') },
    })
    const { farmSummary } = await import('../src/services/reports.js')
    const sum = await farmSummary(owner, farmA, 7, new Date('2026-12-10T08:00:00Z'))
    expect(sum.daily.at(-1)).toMatchObject({ date: '2026-12-10', liters: 3 })
    expect(sum.daily.at(-2)).toMatchObject({ date: '2026-12-09', liters: 0 })
    // Instants written by Prisma and the database clock agree with the real time.
    const [row] = await prisma.$queryRaw`SELECT extract(epoch FROM "startedAt")::float8 AS s, extract(epoch FROM now())::float8 AS now FROM "IrrigationRun" WHERE "piRunId" = 'midnight'`
    expect(row.s).toBe(Date.parse('2026-12-09T23:33:26Z') / 1000)
    expect(Math.abs(row.now * 1000 - Date.now())).toBeLessThan(60_000)
  })

  it('a Member only gets plots with viewReports', async () => {
    const res = await as.memberA.get(`/api/farms/${farmA.id}/reports/summary?days=30`)
    expect(res.body.totalLiters).toBe(2) // plot 1 only
    expect(res.body.byPlot.map((p) => p.plotId)).toEqual([p1.id])
    const runs = (await as.memberA.get(`/api/farms/${farmA.id}/runs?days=7`)).body.runs
    expect(new Set(runs.map((r) => r.plotId))).toEqual(new Set([p1.id]))
    expect((await as.memberA.get(`/api/farms/${farmA.id}/runs?plotId=${p2.id}`)).status).toBe(404)
    expect((await as.memberA.get(`/api/plots/${p2.id}/readings`)).status).toBe(403)
    expect((await as.clientB.get(`/api/farms/${farmA.id}/reports/summary`)).status).toBe(404)
  })

  it('moisture readings are averaged into chart buckets', async () => {
    const now = Date.now() // the query is relative to now
    await prisma.sensorReading.createMany({
      data: [
        { plotId: p1.id, moisture: 40, recordedAt: new Date(now - 60 * 1000) },
        { plotId: p1.id, moisture: 50, recordedAt: new Date(now - 30 * 1000) },
      ],
    })
    const res = await as.memberA.get(`/api/plots/${p1.id}/readings?days=7`)
    expect(res.status).toBe(200)
    expect(res.body.bucket).toBe('1 hour')
    const values = res.body.points.map((p) => p.moisture)
    expect(values.length).toBeGreaterThanOrEqual(1)
    expect(values.reduce((a, b) => a + b, 0) / values.length).toBeGreaterThanOrEqual(40)
  })
})

describe('audit log', () => {
  it('staff see everything, a Client only their farm, Members nothing', async () => {
    await as.clientA.patch(`/api/plots/${p1.id}`, { crop: 'Beans' })
    await as.clientB.patch(`/api/farms/${farmB.id}`, { name: 'B renamed' })
    const forClient = (await as.clientA.get('/api/audit')).body.entries
    expect(forClient.every((e) => e.farmId === farmA.id)).toBe(true)
    expect(forClient[0]).not.toHaveProperty('ip')
    expect(typeof forClient[0].id).toBe('string')
    expect((await as.clientA.get(`/api/audit?farmId=${farmB.id}`)).status).toBe(403)
    expect((await as.memberA.get('/api/audit')).status).toBe(403)
    const forAdmin = (await as.admin.get('/api/audit')).body.entries
    expect(new Set(forAdmin.map((e) => e.farmId))).toEqual(new Set([farmA.id, farmB.id]))
    expect(forAdmin[0]).toHaveProperty('ip')
  })
})
