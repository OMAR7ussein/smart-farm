import { z } from 'zod'

// Shapes of the messages a Pi sends (pi/docs/MQTT.md → "Pi → server").
// Everything from a device is untrusted input: anything that doesn't match
// is dropped. Unknown extra fields are ignored (the contract may grow).

const ts = z.iso.datetime({ offset: true })
const plot = z.number().int().min(1).max(64)
const pct = z.number().min(-5).max(105).nullable() // sensors can read slightly outside 0..100
const nonNeg = z.number().min(0).max(1e6)
const source = z.enum(['manual', 'timed', 'auto', 'schedule'])
const shortText = z.string().max(200)
// Passed through untouched by the Pi; kept small.
const meta = z
  .record(z.string(), z.unknown())
  .nullable()
  .optional()
  .refine((m) => !m || JSON.stringify(m).length <= 2000, 'META_TOO_LARGE')

const base = { device_id: z.string().max(64), ts }

export const statusSchema = z.object({
  ...base,
  ts: ts.optional(), // the Last Will is written in advance and has no ts
  device_id: z.string().max(64).optional(),
  state: z.enum(['online', 'offline']),
  reason: shortText.nullable().optional(),
  version: z.string().max(40).nullable().optional(),
  simulated: z.boolean().optional(),
  plots: z.number().int().min(0).max(64).optional(),
})

export const heartbeatSchema = z.object({ ...base, uptime_s: z.number().min(0).optional() })

export const telemetrySchema = z.object({
  ...base,
  plots: z
    .array(
      z.object({
        plot,
        moisture_pct: pct,
        raw_v: z.number().min(-1).max(10).nullable().optional(),
        valve: z.boolean(),
        mode: z.string().max(20).optional(),
      }),
    )
    .max(64),
  tank_pct: pct,
  tank_level_cm: z.number().min(-10).max(1000).nullable().optional(),
  flow_lpm: nonNeg.nullable().optional(),
  pump: z.boolean(),
  active_run: z.object({ run_id: z.string().max(64), plot, source, liters: nonNeg.nullable().optional() }).nullable().optional(),
  queued: z.array(z.object({ plot, source })).max(100).optional(),
})

const runInfo = {
  ...base,
  run_id: z.string().min(1).max(64),
  plot,
  source,
  target_liters: nonNeg.nullable().optional(),
  duration_s: nonNeg.nullable().optional(),
  schedule_id: z.string().max(64).nullable().optional(),
  occurrence: z.string().max(100).nullable().optional(),
  cmd_id: z.string().max(64).nullable().optional(),
  meta,
  started_at: ts.nullable().optional(),
}

const pctOrNull = z.number().min(-5).max(105).nullable().optional()

export const eventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('run_started'), ...runInfo }),
  z.object({
    type: z.literal('run_finished'),
    ...runInfo,
    ended_at: ts,
    result: z.enum(['done', 'stopped_early', 'failed', 'skipped']),
    reason: z.string().max(40).nullable().optional(),
    liters: nonNeg.nullable().optional(),
  }),
  // End of an automatic cycle (its pulses are runs with meta.cycle_id / meta.pulse).
  z.object({
    type: z.literal('run_cycle_finished'),
    ...base,
    cycle_id: z.string().min(1).max(64),
    plot,
    trigger: z.enum(['auto', 'auto_now']).optional(),
    cmd_id: z.string().max(64).nullable().optional(),
    meta,
    target_pct: pctOrNull,
    moisture_start: pctOrNull,
    moisture_end: pctOrNull,
    pulses: z.number().int().min(0).max(1000),
    liters: nonNeg,
    started_at: ts.nullable().optional(),
    ended_at: ts,
    result: z.enum(['done', 'stopped_early', 'failed']),
    reason: z.string().max(40).nullable().optional(),
  }),
])

/** meta.cycle_id / meta.pulse of an automatic pulse. */
export const pulseMetaSchema = z.object({
  cycle_id: z.string().min(1).max(64),
  pulse: z.number().int().min(1).max(1000),
  trigger: z.enum(['auto', 'auto_now']).optional(),
  target_pct: pctOrNull,
  moisture: pctOrNull,
})

export const alertSchema = z.object({
  ...base,
  kind: z.enum(['tank_low', 'sensor_fault', 'irrigation_failed', 'irrigation_stopped_early', 'irrigation_skipped']),
  message: shortText.optional(),
  plot: plot.nullable().optional(),
  run_id: z.string().max(64).nullable().optional(),
  schedule_id: z.string().max(64).nullable().optional(),
  reason: z.string().max(40).nullable().optional(),
})

export const ackSchema = z.object({
  ...base,
  cmd_id: z.string().max(64),
  type: z.string().max(20).optional(),
  ok: z.boolean(),
  error: z.string().max(40).nullable().optional(),
})

export const SCHEMAS = {
  status: statusSchema,
  heartbeat: heartbeatSchema,
  telemetry: telemetrySchema,
  event: eventSchema,
  alert: alertSchema,
  ack: ackSchema,
}
