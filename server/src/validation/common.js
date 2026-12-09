import { z } from 'zod'

export const uuid = z.string().uuid()
export const idParams = z.object({ id: uuid })

export const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email())

// bcrypt only uses the first 72 bytes of a password, so longer ones are
// rejected instead of being silently truncated.
export const password = z
  .string()
  .min(8, 'PASSWORD_TOO_SHORT')
  .refine((p) => Buffer.byteLength(p, 'utf8') <= 72, 'PASSWORD_TOO_LONG')

export const name = z.string().trim().min(1).max(100)

export const role = z.enum(['OWNER', 'ADMIN', 'CLIENT', 'MEMBER'])
export const language = z.enum(['AR', 'EN'])
export const theme = z.enum(['SYSTEM', 'LIGHT', 'DARK'])

export const plotAccessEntry = z.object({
  plotId: uuid,
  viewReports: z.boolean(),
  controlIrrigation: z.boolean(),
  editPlots: z.boolean(),
})
export const plotAccessList = z.array(plotAccessEntry).max(500)
