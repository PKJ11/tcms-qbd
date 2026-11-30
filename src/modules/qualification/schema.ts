import { z } from 'zod'

export const createTechniqueSchema = z.object({
  name: z
    .string()
    .min(2,   'Technique name must be at least 2 characters')
    .max(150, 'Technique name too long'),

  type: z.enum(['METHOD', 'INSTRUMENT', 'TECHNIQUE']),

  departmentId: z
    .string()
    .min(1, 'Department is required'),
})

export const createQualificationSchema = z.object({
  // ANALYST (default) needs a technique; REVIEWER (Analytical Data Review) has none
  type: z.enum(['ANALYST', 'REVIEWER']).default('ANALYST'),

  personId: z
    .string()
    .min(1, 'Person is required'),

  techniqueId: z
    .string()
    .optional(),

  performedOn: z
    .string()
    .min(1, 'Performance date is required'),

  // No longer captured on the form; kept optional for older records/clients
  supervisorId: z
    .string()
    .optional(),
}).refine(
  (d) => d.type === 'REVIEWER' || !!d.techniqueId,
  { message: 'Technique is required', path: ['techniqueId'] }
)