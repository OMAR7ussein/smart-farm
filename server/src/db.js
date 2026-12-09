import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/prisma/index.js'
import { config } from './config.js'

// One shared Prisma client (and connection pool) for the whole process.
// Prisma 7 connects through a driver adapter — here node-postgres.
export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: config.DATABASE_URL }),
})
