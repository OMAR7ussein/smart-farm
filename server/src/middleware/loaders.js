import { prisma } from '../db.js'
import { HttpError } from './errors.js'
import { canAccessFarm, canSeePlot } from '../auth/permissions.js'

// Load a farm / plot and check the user may see it. Anything outside the
// user's reach answers 404, exactly like a row that doesn't exist, so other
// tenants' ids can't be probed.

export async function loadFarm(user, farmId, query = {}) {
  if (!canAccessFarm(user, farmId)) throw new HttpError(404, 'FARM_NOT_FOUND')
  const farm = await prisma.farm.findUnique({ where: { id: farmId }, ...query })
  if (!farm) throw new HttpError(404, 'FARM_NOT_FOUND')
  return farm
}

export async function loadPlot(user, plotId, include = {}) {
  const plot = await prisma.plot.findUnique({ where: { id: plotId }, include: { farm: true, ...include } })
  if (!plot || !canSeePlot(user, plot)) throw new HttpError(404, 'PLOT_NOT_FOUND')
  return plot
}
