import { z } from 'zod'

/**
 * Painel do barbeiro (spec 004, R20): o que ele gerou e ganhou no período, em todas as barbearias
 * ou numa. GET /me/dashboard?from=AAAA-MM-DD&to=AAAA-MM-DD&barbershopId=… (sem datas = o mês atual
 * em São Paulo; fim inclusivo). Só os dados de quem pede.
 */

const dateSchema = z.iso.date('Informe uma data válida.')

export const barberDashboardQuerySchema = z
  .object({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    barbershopId: z.uuid().optional(),
  })
  .strict()

export const barberDashboardResponseSchema = z.object({
  from: z.string(),
  to: z.string(),
  /** null = todas as barbearias do barbeiro. */
  barbershopId: z.uuid().nullable(),
  totals: z.object({
    revenueCents: z.number().int(),
    commissionCents: z.number().int(),
    tipCents: z.number().int(),
    completedCount: z.number().int(),
    /** Comissão ÷ faturamento em pontos-base (100% = 10.000); null sem faturamento. */
    marginBp: z.number().int().nullable(),
    averageTicketCents: z.number().int().nullable(),
    /** Média das notas (1–5) com uma casa; null sem avaliação. */
    averageRating: z.number().nullable(),
    reviewCount: z.number().int(),
  }),
  /** Até 3, da maior média para a menor. */
  topServices: z.array(
    z.object({
      service: z.object({ id: z.uuid(), name: z.string() }),
      barbershop: z.object({ id: z.uuid(), name: z.string() }),
      averageRating: z.number(),
      reviewCount: z.number().int(),
    }),
  ),
})

export const dashboardErrorMessages = {
  INVALID_PERIOD: 'O fim do período precisa ser no início ou depois.',
  BARBERSHOP_NOT_FOUND: 'Você não atende nesta barbearia.',
} as const

export type BarberDashboardQuery = z.input<typeof barberDashboardQuerySchema>
export type BarberDashboardResponse = z.infer<typeof barberDashboardResponseSchema>
