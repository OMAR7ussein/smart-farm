import 'dotenv/config'
import { z } from 'zod'

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1')

// Every setting the server reads from the environment, validated once at
// startup so a missing or malformed value fails fast with a clear message
// instead of surfacing later as a confusing runtime error.
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgresql:// connection string'),
  // Comma-separated list of origins allowed to call the API from a browser.
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  // Public URL of the web app — used to build links in emails.
  APP_URL: z.string().url().default('http://localhost:5173'),

  // ── Auth ──
  JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters (use a long random string)'),
  ACCESS_TOKEN_TTL_MIN: z.coerce.number().int().min(1).max(60).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  INVITE_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  PASSWORD_RESET_TTL_MIN: z.coerce.number().int().min(5).max(24 * 60).default(60),

  // ── Email (any SMTP provider: Gmail now, Brevo later) ──
  // Leave SMTP_HOST empty in development to print emails to the server log instead of sending them.
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_SECURE: bool, // true for port 465, false for 587 (STARTTLS)
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  MAIL_FROM: z.string().default('Smart Farm <no-reply@smartfarm.local>'),

  // ── Uploaded files (payment screenshots) ──
  // Private folder, never served as static files. Relative paths are from the server folder.
  UPLOADS_DIR: z.string().default('uploads'),

  // ── MQTT (the Raspberry Pi link, pi/docs/MQTT.md) ──
  // Empty MQTT_URL = no device link (the website works, commands are refused).
  // mqtt://host:1883, or mqtts://host:8883 with TLS (MQTT_CA_FILE for a private CA).
  MQTT_URL: z
    .string()
    .regex(/^(mqtts?:\/\/.+)?$/, 'must look like mqtt://host:1883 or mqtts://host:8883')
    .default(''),
  MQTT_USER: z.string().default('server'),
  MQTT_PASSWORD: z.string().default(''),
  MQTT_CA_FILE: z.string().default(''),
  // Fixed id + persistent session: the broker keeps the Pi's events for the server while it restarts.
  MQTT_CLIENT_ID: z.string().min(1).max(64).default('smartfarm-server'),
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n')
  console.error(`Invalid environment configuration:\n${problems}\nSee server/.env.example`)
  process.exit(1)
}

const env = parsed.data
if (env.NODE_ENV === 'production' && !env.SMTP_HOST) {
  console.error('Invalid environment configuration: SMTP_HOST is required in production (emails cannot be sent).')
  process.exit(1)
}

export const config = {
  ...env,
  corsOrigins: env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
}
