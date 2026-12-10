// One-time cleanup of the development database (never production).
//
// Removes the demo farm's data recorded before the time-zone fix (those rows
// were stored 2 hours early) and the test cash payments, then puts the demo
// Client's subscription back to what its remaining payments give.
// The farm, its plots, devices, accounts, settings, schedules and the audit
// log stay.
//
//   node scripts/cleanup-dev-data.mjs            → shows what it would delete
//   node scripts/cleanup-dev-data.mjs --apply    → deletes, in one transaction
import 'dotenv/config'
import { prisma } from '../src/db.js'

const DEMO_FARM_NAME = 'Greenhouse Farm — Ismailia'
const DEMO_CLIENT_EMAIL = 'client@smartfarm.local'
// When the DB-session time-zone fix went in (2026-12-10 01:44 Cairo time).
const CUTOFF = new Date('2026-12-10T01:44:25+02:00')
const apply = process.argv.includes('--apply')

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production.')
  process.exit(1)
}
const [{ db }] = await prisma.$queryRaw`SELECT current_database() AS db`

const farm = await prisma.farm.findFirst({ where: { name: DEMO_FARM_NAME } })
if (!farm) {
  console.error(`Demo farm "${DEMO_FARM_NAME}" not found in database "${db}".`)
  process.exit(1)
}
const client = await prisma.user.findUnique({ where: { email: DEMO_CLIENT_EMAIL }, include: { subscription: true } })
const sub = client?.subscription

const before = { lt: CUTOFF }
const farmId = farm.id
const where = {
  sensorReadings: { plot: { farmId }, receivedAt: before },
  farmReadings: { farmId, receivedAt: before },
  irrigationRuns: { farmId, createdAt: before },
  autoCycles: { farmId, createdAt: before },
  irrigationCommands: { farmId, createdAt: before },
  alerts: { farmId, createdAt: before },
}
const cashPayments = sub ? await prisma.payment.findMany({ where: { subscriptionId: sub.id, method: 'CASH' }, include: { receipt: true } }) : []

const counts = {
  sensorReadings: await prisma.sensorReading.count({ where: where.sensorReadings }),
  farmReadings: await prisma.farmReading.count({ where: where.farmReadings }),
  irrigationRuns: await prisma.irrigationRun.count({ where: where.irrigationRuns }),
  autoCycles: await prisma.autoCycle.count({ where: where.autoCycles }),
  irrigationCommands: await prisma.irrigationCommand.count({ where: where.irrigationCommands }),
  alerts: await prisma.alert.count({ where: where.alerts }),
  cashPayments: cashPayments.length,
  cashReceipts: cashPayments.filter((p) => p.receipt).length,
}
const totals = {
  sensorReadings: await prisma.sensorReading.count({ where: { plot: { farmId } } }),
  farmReadings: await prisma.farmReading.count({ where: { farmId } }),
  irrigationRuns: await prisma.irrigationRun.count({ where: { farmId } }),
  autoCycles: await prisma.autoCycle.count({ where: { farmId } }),
  irrigationCommands: await prisma.irrigationCommand.count({ where: { farmId } }),
  alerts: await prisma.alert.count({ where: { farmId } }),
  cashPayments: cashPayments.length,
  cashReceipts: cashPayments.filter((p) => p.receipt).length,
}

// The subscription after removing the cash payments: paid until the latest
// remaining approved period.
const remaining = sub
  ? await prisma.payment.findFirst({
      where: { subscriptionId: sub.id, status: 'APPROVED', method: { not: 'CASH' } },
      orderBy: { periodEnd: 'desc' },
    })
  : null
const paidUntil = remaining?.periodEnd ?? null

console.log(`Database: ${db}   farm: ${farm.name}   cutoff: ${CUTOFF.toISOString()}`)
console.log(apply ? 'Deleting:' : 'Would delete (dry run, nothing changed):')
for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(20)} ${String(v).padStart(6)}  of ${totals[k]}`)
if (sub) console.log(`  subscription paidUntil: ${sub.paidUntil?.toISOString() ?? '—'}  →  ${paidUntil?.toISOString() ?? '—'}`)

if (!apply) {
  console.log('\nRun again with --apply to delete.')
  await prisma.$disconnect()
  process.exit(0)
}

await prisma.$transaction(async (tx) => {
  await tx.sensorReading.deleteMany({ where: where.sensorReadings })
  await tx.farmReading.deleteMany({ where: where.farmReadings })
  await tx.irrigationRun.deleteMany({ where: where.irrigationRuns })
  await tx.autoCycle.deleteMany({ where: where.autoCycles })
  await tx.irrigationCommand.deleteMany({ where: where.irrigationCommands })
  await tx.alert.deleteMany({ where: where.alerts })

  if (sub) {
    const receiptIds = cashPayments.map((p) => p.receipt?.id).filter(Boolean)
    await tx.receipt.deleteMany({ where: { id: { in: receiptIds } } })
    await tx.payment.deleteMany({ where: { id: { in: cashPayments.map((p) => p.id) } } })
    await tx.subscription.update({ where: { id: sub.id }, data: { paidUntil, noticeSentForEnd: null, expiredSentForEnd: null } })
    // Test receipts are gone: the next number continues after the last real one.
    for (const { year } of await tx.receiptCounter.findMany()) {
      const last = await tx.receipt.aggregate({ where: { year }, _max: { seq: true } })
      await tx.receiptCounter.update({ where: { year }, data: { last: last._max.seq ?? 0 } })
    }
  }

  // "Last watered / last reading" of each plot from what is left.
  for (const plot of await tx.plot.findMany({ where: { farmId } })) {
    const run = await tx.irrigationRun.findFirst({ where: { plotId: plot.id, endedAt: { not: null } }, orderBy: { endedAt: 'desc' } })
    const reading = await tx.sensorReading.findFirst({ where: { plotId: plot.id }, orderBy: { recordedAt: 'desc' } })
    await tx.plot.update({ where: { id: plot.id }, data: { lastWateredAt: run?.endedAt ?? null, lastReadingAt: reading?.recordedAt ?? plot.lastReadingAt } })
  }
})
console.log('Done.')
await prisma.$disconnect()
