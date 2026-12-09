import { execSync } from 'node:child_process'

// Brings the test database up to the latest migration before the run (so
// the tests always use the real schema and catch broken migrations).
// `migrate deploy` only applies pending migrations and never deletes data;
// the tables are emptied between tests by resetDb() in helpers.js.
export default function setup() {
  const url = process.env.TEST_DATABASE_URL
  if (!/\/[^/?]+_test(\?|$)/.test(url)) {
    throw new Error('TEST_DATABASE_URL must point to a database whose name ends with "_test".')
  }
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: { ...process.env, DATABASE_URL: url } })
}
