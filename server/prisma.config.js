import 'dotenv/config'
import { defineConfig } from 'prisma/config'

// Prisma CLI configuration (Prisma 7: the connection URL lives here, not in schema.prisma).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node prisma/seed.js',
  },
  datasource: {
    // Read directly (not via env()) so `prisma generate` also works before
    // .env exists, e.g. during `npm install` in a fresh clone or Docker build.
    url: process.env.DATABASE_URL ?? '',
  },
})
