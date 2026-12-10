import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/prisma/index.js'
import { config } from './config.js'

// One shared Prisma client (and connection pool) for the whole process.
// Prisma 7 connects through a driver adapter — here node-postgres.
// The session time zone is pinned to UTC: the adapter sends and reads
// timestamps as UTC wall-clock values, so a server whose default TimeZone is
// local (e.g. Africa/Cairo on a Windows install) would otherwise store every
// instant shifted, and raw SQL (AT TIME ZONE, now()) would see the wrong time.
export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: config.DATABASE_URL, options: '-c TimeZone=UTC' }),
})
