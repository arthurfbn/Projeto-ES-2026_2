import { z } from 'zod'

/**
 * Fechamento de agenda (spec 004, R13; ADR-0019). POST/GET /me/schedule-closures e
 * DELETE /me/schedule-closures/:closureId. Sem `barbershopId` = todas as barbearias.
 */

const instant = z.iso.datetime({ offset: true, message: 'Informe data e hora.' })

export const createClosureRequestSchema = z
  .object({
    barbershopId: z.uuid().optional(),
    startsAt: instant,
    endsAt: instant,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'O fim precisa ser depois do início.' })
    }
  })

export const closureSchema = z.object({
  id: z.uuid(),
  /** null = todas as barbearias. */
  barbershop: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
})

export const closureListResponseSchema = z.object({ closures: z.array(closureSchema) })
export const createClosureResponseSchema = z.object({
  closure: closureSchema,
  /** Agendamentos do período cancelados pelo barbeiro (reembolso integral). */
  cancelledCount: z.number().int(),
})

export const closureErrorMessages = {
  MEMBERSHIP_NOT_FOUND: 'Você não atende nessa barbearia.',
  INVALID_PERIOD: 'O fim precisa ser depois do início.',
  PERIOD_IN_PAST: 'Esse período já passou.',
  CLOSURE_NOT_FOUND: 'Fechamento não encontrado.',
} as const

export type CreateClosureRequest = z.input<typeof createClosureRequestSchema>
export type Closure = z.infer<typeof closureSchema>
export type ClosureListResponse = z.infer<typeof closureListResponseSchema>
export type CreateClosureResponse = z.infer<typeof createClosureResponseSchema>
