import 'dotenv/config'
import { defineConfig } from 'vitest/config'
import os from 'node:os'
import path from 'node:path'

if (!process.env.TEST_DATABASE_URL) {
  throw new Error('Set TEST_DATABASE_URL in server/.env (a separate database — the tests wipe it).')
}
if (process.env.TEST_DATABASE_URL === process.env.DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL must not be the same database as DATABASE_URL.')
}

export default defineConfig({
  test: {
    globalSetup: ['tests/globalSetup.js'],
    // One shared test database → files run one after another.
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? 'silent',
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      JWT_ACCESS_SECRET: 'test-only-secret-that-is-at-least-32-characters-long',
      CORS_ORIGINS: 'http://localhost:5173',
      // Test uploads never touch server/uploads.
      UPLOADS_DIR: path.join(os.tmpdir(), 'smart-farm-test-uploads'),
    },
  },
})
