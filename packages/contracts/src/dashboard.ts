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

/**
 * Painel do gerente (spec 004, R21): GET /me/manager-dashboard?from=&to=&barbershopId=. Sem
 * barbearia, o geral (todas que ele gerencia); com uma que ele não gerencia, 403.
 */
export const managerDashboardQuerySchema = barberDashboardQuerySchema

export const managerDashboardResponseSchema = z.object({
  from: z.string(),
  to: z.string(),
  /** null = geral (todas as barbearias que gerencia). */
  barbershopId: z.uuid().nullable(),
  /** As barbearias que ele gerencia, para o filtro. */
  barbershops: z.array(z.object({ id: z.uuid(), name: z.string() })),
  totals: z.object({
    revenueCents: z.number().int(),
    commissionCents: z.number().int(),
    /** Faturamento − comissões (não é lucro: o MVP não registra despesas). */
    resultCents: z.number().int(),
    /** Resultado ÷ faturamento em pontos-base; null sem faturamento; negativo se as comissões passarem do faturamento. */
    marginBp: z.number().int().nullable(),
    completedCount: z.number().int(),
    cancelledCount: z.number().int(),
    noShowCount: z.number().int(),
  }),
  /** Do maior faturamento para o menor; quem não atendeu no período aparece com zeros. */
  barbers: z.array(
    z.object({
      membershipId: z.uuid(),
      name: z.string(),
      barbershop: z.object({ id: z.uuid(), name: z.string() }),
      revenueCents: z.number().int(),
      commissionCents: z.number().int(),
      completedCount: z.number().int(),
    }),
  ),
})

export const dashboardErrorMessages = {
  INVALID_PERIOD: 'O fim do período precisa ser no início ou depois.',
  BARBERSHOP_NOT_FOUND: 'Você não atende nesta barbearia.',
  NOT_A_MANAGER: 'Você não gerencia esta barbearia.',
} as const

export type BarberDashboardQuery = z.input<typeof barberDashboardQuerySchema>
export type BarberDashboardResponse = z.infer<typeof barberDashboardResponseSchema>
export type ManagerDashboardQuery = z.input<typeof managerDashboardQuerySchema>
export type ManagerDashboardResponse = z.infer<typeof managerDashboardResponseSchema>
