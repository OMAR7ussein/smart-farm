// Seeds the database. Safe to run more than once: existing rows are left alone.
//
// - Always: the platform Owner account (SEED_OWNER_*).
// - If SEED_DEMO=true: the maquette demo farm (6 plots + its devices) with an
//   Admin, a Client and a Member account, mirroring the old mock data.
//   No fake sensor readings are created — history comes from the Pi (or the
//   simulator) once it is connected.
import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { prisma } from '../src/db.js'

const BCRYPT_ROUNDS = 12

function required(name) {
  const value = process.env[name]?.trim()
  if (!value) {
    console.error(`Missing ${name} in server/.env (see .env.example)`)
    process.exit(1)
  }
  return value
}

async function ensureUser({ email, ...data }) {
  const normalized = email.toLowerCase()
  const existing = await prisma.user.findUnique({ where: { email: normalized } })
  if (existing) {
    console.log(`  = user ${normalized} already exists (${existing.role})`)
    return existing
  }
  const user = await prisma.user.create({ data: { email: normalized, ...data } })
  console.log(`  + user ${normalized} (${user.role})`)
  return user
}

async function seedOwner() {
  const password = required('SEED_OWNER_PASSWORD')
  if (password.length < 8) {
    console.error('SEED_OWNER_PASSWORD must be at least 8 characters')
    process.exit(1)
  }
  const existingOwner = await prisma.user.findFirst({ where: { role: 'OWNER' } })
  if (existingOwner) {
    console.log(`  = owner already exists (${existingOwner.email})`)
    return existingOwner
  }
  return ensureUser({
    email: required('SEED_OWNER_EMAIL'),
    name: process.env.SEED_OWNER_NAME?.trim() || 'Owner',
    role: 'OWNER',
    passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
  })
}

const DEMO_FARM_NAME = 'Greenhouse Farm — Ismailia'

const DEMO_PLOTS = [
  { channel: 1, name: 'Plot 1', crop: 'Tomatoes', icon: 'tomato', moistureThreshold: 35 },
  { channel: 2, name: 'Plot 2', crop: 'Peppers', icon: 'pepper', moistureThreshold: 35 },
  { channel: 3, name: 'Plot 3', crop: 'Cucumbers', icon: 'cucumber', moistureThreshold: 35 },
  { channel: 4, name: 'Plot 4', crop: 'Lettuce', icon: 'lettuce', moistureThreshold: 30 },
  { channel: 5, name: 'Plot 5', crop: 'Strawberries', icon: 'strawberry', moistureThreshold: 35 },
  { channel: 6, name: 'Plot 6', crop: 'Herbs', icon: 'sprout', moistureThreshold: 30 },
]

async function seedDemo(owner) {
  const password = required('SEED_DEMO_PASSWORD')
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS)

  let farm = await prisma.farm.findFirst({ where: { name: DEMO_FARM_NAME } })
  if (farm) {
    console.log(`  = farm "${farm.name}" already exists`)
  } else {
    farm = await prisma.farm.create({
      data: {
        name: DEMO_FARM_NAME,
        location: 'Ismailia, Egypt',
        plots: { create: DEMO_PLOTS },
        devices: {
          create: [
            { key: 'adc-1', name: 'ADS1115 ADC #1 (0x48)', type: 'ADC' },
            { key: 'adc-2', name: 'ADS1115 ADC #2 (0x49)', type: 'ADC' },
            ...DEMO_PLOTS.map((p) => ({ key: `moisture-${p.channel}`, name: `Soil Moisture — ${p.name}`, type: 'SENSOR' })),
            ...DEMO_PLOTS.map((p) => ({ key: `valve-${p.channel}`, name: `Valve — ${p.name}`, type: 'ACTUATOR' })),
            { key: 'pump', name: 'R385 Water Pump', type: 'ACTUATOR' },
            { key: 'flow', name: 'Water Flow Sensor', type: 'SENSOR' },
            { key: 'tank-level', name: 'Water Tank Level Sensor (ultrasonic)', type: 'SENSOR' },
          ],
        },
      },
      include: { plots: true },
    })
    // Link each plot's sensor and valve to its plot.
    for (const plot of farm.plots) {
      await prisma.device.updateMany({
        where: { farmId: farm.id, key: { in: [`moisture-${plot.channel}`, `valve-${plot.channel}`] } },
        data: { plotId: plot.id },
      })
    }
    console.log(`  + farm "${farm.name}" with ${DEMO_PLOTS.length} plots and devices`)
  }

  // The farm's Raspberry Pi (or the simulator). deviceId/secret must match
  // device.id / device.secret in pi/config.yaml (or config.sim.yaml).
  const deviceId = process.env.SEED_DEVICE_ID?.trim() || 'dev-001'
  const existingController = await prisma.controller.findUnique({ where: { deviceId } })
  if (existingController) {
    console.log(`  = controller ${deviceId} already exists`)
  } else {
    const controller = await prisma.controller.create({
      data: {
        deviceId,
        secretHash: await bcrypt.hash(required('SEED_DEVICE_SECRET'), BCRYPT_ROUNDS),
        farmId: farm.id,
      },
    })
    await prisma.device.updateMany({ where: { farmId: farm.id }, data: { controllerId: controller.id } })
    console.log(`  + controller ${deviceId} linked to "${farm.name}"`)
  }

  await ensureUser({ email: 'admin@smartfarm.local', name: 'Admin', role: 'ADMIN', passwordHash, createdById: owner.id })
  const client = await ensureUser({
    email: 'client@smartfarm.local',
    name: 'Client',
    role: 'CLIENT',
    farmId: farm.id,
    passwordHash,
    createdById: owner.id,
  })
  const member = await ensureUser({
    email: 'member@smartfarm.local',
    name: 'Member',
    role: 'MEMBER',
    farmId: farm.id,
    viewDevices: true,
    passwordHash,
    createdById: client.id,
  })

  // Same per-plot access as the old mock member: full control on plots 1–2,
  // view-only on plot 3, nothing on 4–6.
  const plots = await prisma.plot.findMany({ where: { farmId: farm.id, channel: { in: [1, 2, 3] } } })
  for (const plot of plots) {
    const canControl = plot.channel !== 3
    await prisma.plotAccess.upsert({
      where: { userId_plotId: { userId: member.id, plotId: plot.id } },
      update: {},
      create: { userId: member.id, plotId: plot.id, viewReports: true, controlIrrigation: canControl, editPlots: false },
    })
  }
}

async function main() {
  console.log('Seeding…')
  const owner = await seedOwner()
  if (process.env.SEED_DEMO === 'true') await seedDemo(owner)
  console.log('Done.')
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
