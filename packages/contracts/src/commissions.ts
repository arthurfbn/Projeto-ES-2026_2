import { z } from 'zod'

/**
 * Tipos de regra de comissão (spec 003, R18; ADR-0014, ADR-0025): percentual em pontos-base
 * (100% = 10.000, até duas casas), fixa em centavos por atendimento, ou escalonada em faixas sobre o
 * faturamento do mês. Usados pelo catálogo de regras (#48) e pela diária (#69). O catálogo, a
 * ativação por barbeiro e a proposta de comissão entram com as suas issues.
 */

const percentageMessage = 'Informe um percentual de 0 a 100, com até duas casas.'
const tiersMessage = 'Faixas com limites crescentes; a última fica sem limite.'

export const percentageBpSchema = z
  .number()
  .refine((value) => Number.isInteger(value) && value >= 0 && value <= 10_000, percentageMessage)

export const fixedCentsSchema = z
  .number()
  .refine((value) => Number.isInteger(value) && value > 0, 'Informe um valor maior que zero.')

export const commissionTierSchema = z
  .object({
    /** Até quanto do faturamento do mês vale esta faixa; null = sem limite (a última). */
    upToCents: z.number().int().positive().nullable(),
    percentageBp: percentageBpSchema,
  })
  .strict()

/** Faixas crescentes, a última sem limite (mesma regra do core da API). */
export const commissionTiersSchema = z
  .array(commissionTierSchema)
  .min(1, tiersMessage)
  .max(10, 'Até 10 faixas.')
  .refine((tiers) => {
    const last = tiers[tiers.length - 1]
    if (!last || last.upToCents !== null) return false
    let previous = 0
    for (const tier of tiers.slice(0, -1)) {
      if (tier.upToCents === null || tier.upToCents <= previous) return false
      previous = tier.upToCents
    }
    return true
  }, tiersMessage)

export const commissionTermsSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('percentage'), percentageBp: percentageBpSchema }).strict(),
  z.object({ kind: z.literal('fixed'), fixedCents: fixedCentsSchema }).strict(),
  z.object({ kind: z.literal('tiered'), tiers: commissionTiersSchema }).strict(),
])

export type CommissionTier = z.infer<typeof commissionTierSchema>
export type CommissionTerms = z.infer<typeof commissionTermsSchema>

/**
 * Catálogo e ativações (R18, R18a; ADR-0025). A regra fica no catálogo da barbearia e é **ativada**
 * para um ou vários barbeiros; datas em São Paulo (AAAA-MM-DD, inclusivas).
 */

const dateSchema = z.iso.date('Informe uma data válida.')
const nameSchema = z.string().trim().min(1, 'Dê um nome à regra.').max(60, 'Nome longo demais.')
const durationMessage = 'A duração é em dias inteiros, a partir de 1.'
const weekdaysMessage = 'Escolha dias da semana de domingo a sábado.'

/** #82: dia da semana como no `getUTCDay`: 0 = domingo … 6 = sábado. */
export const weekdaySchema = z.number().refine((value) => Number.isInteger(value) && value >= 0 && value <= 6, weekdaysMessage)

/** POST /barbershops/:barbershopId/commission-rules (só gerente). */
export const createCommissionRuleRequestSchema = z.intersection(
  z
    .object({
      name: nameSchema,
      /** null = geral (todos os serviços). */
      serviceId: z.uuid().nullable().default(null),
      /** null = sem fim; senão, quantos dias cada ativação dura. */
      durationDays: z
        .number()
        .refine((value) => Number.isInteger(value) && value >= 1, durationMessage)
        .nullable()
        .default(null),
      /** #82: dias da semana em que a regra vale; vazio (ou os sete) = todos os dias. */
      weekdays: z.array(weekdaySchema).max(7, weekdaysMessage).default([]),
    })
    .strict(),
  commissionTermsSchema,
)

/** POST …/commission-rules/:ruleId/activations: aplica a regra a um ou vários barbeiros de uma vez. */
export const activateCommissionRuleRequestSchema = z
  .object({
    membershipIds: z.array(z.uuid()).min(1, 'Escolha ao menos um barbeiro.').max(50, 'Barbeiros demais de uma vez.'),
    startsOn: dateSchema,
  })
  .strict()

/** POST …/commission-activations/:activationId/end: encerra antes do fim previsto (só encurta). */
export const endCommissionActivationRequestSchema = z.object({ endsOn: dateSchema }).strict()

export const commissionRuleSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** null = regra geral. */
  service: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  terms: commissionTermsSchema,
  durationDays: z.number().int().nullable(),
  /** Em ordem; vazio = todos os dias. */
  weekdays: z.array(z.number().int()),
})

export const commissionActivationStatusSchema = z.enum(['scheduled', 'active', 'ended'])

/**
 * R18b: automatic = valeu direto; pending = proposta aguardando o barbeiro; accepted/declined = respondida;
 * expired = proposta sem resposta até o dia do início (caiu).
 */
export const commissionAcceptanceSchema = z.enum(['automatic', 'pending', 'accepted', 'declined', 'expired'])

export const commissionActivationSchema = z.object({
  id: z.uuid(),
  rule: commissionRuleSchema,
  startsOn: z.string(),
  /** null = sem fim. */
  endsOn: z.string().nullable(),
  status: commissionActivationStatusSchema,
  /** Das que valem hoje no mesmo escopo, esta é a que vence pela precedência (ADR-0025). */
  effective: z.boolean(),
  acceptance: commissionAcceptanceSchema,
})

/**
 * R18c: GET /me/commission-proposals (propostas pendentes do barbeiro, em todas as barbearias) e
 * POST /me/commission-proposals/:activationId/accept | /decline.
 */
export const commissionProposalSchema = z.object({
  activation: commissionActivationSchema,
  membershipId: z.uuid(),
  barbershop: z.object({ id: z.uuid(), name: z.string() }),
  /** Último dia para responder (o dia do início, inclusive). */
  respondBy: z.string(),
})
export const commissionProposalListResponseSchema = z.object({ proposals: z.array(commissionProposalSchema) })

/** GET /barbershops/:barbershopId/commission-rules (catálogo, só gerente). */
export const commissionRuleListResponseSchema = z.object({ rules: z.array(commissionRuleSchema) })
export const commissionRuleResponseSchema = z.object({ rule: commissionRuleSchema })

/**
 * Ativações de um barbeiro: GET /barbershops/:barbershopId/memberships/:membershipId/commission-activations
 * (gerente) e GET /memberships/:membershipId/commission-activations (o próprio barbeiro, só leitura).
 */
export const commissionActivationListResponseSchema = z.object({
  activations: z.array(commissionActivationSchema),
})

/** Resposta da ativação em lote: uma por barbeiro escolhido. */
export const commissionActivationsResponseSchema = z.object({
  activations: z.array(commissionActivationSchema.extend({ barber: z.object({ name: z.string() }) })),
})

export const commissionActivationResponseSchema = z.object({ activation: commissionActivationSchema })

/**
 * Lançamentos de comissão (R19–R21): um por atendimento concluído e pago, do mês pedido (AAAA-MM,
 * calendário de São Paulo; sem mês = o atual). GET /memberships/:membershipId/commission-entries (o
 * próprio barbeiro) e GET /barbershops/:barbershopId/memberships/:membershipId/commission-entries (gerente).
 */
const monthMessage = 'Informe o mês como AAAA-MM.'
export const commissionEntriesQuerySchema = z
  .object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, monthMessage).optional() })
  .strict()

export const commissionEntrySchema = z.object({
  id: z.uuid(),
  appointmentId: z.uuid(),
  /** Dia do atendimento (AAAA-MM-DD). */
  attendedOn: z.string(),
  service: z.object({ id: z.uuid(), name: z.string() }),
  /** Preço congelado do atendimento, sem gorjeta. */
  baseCents: z.number().int(),
  commissionCents: z.number().int(),
  /** Gorjeta paga no atendimento: do barbeiro, fora da base da comissão. */
  tipCents: z.number().int(),
  /** null = "sem regra" (R20): nenhuma ativação valia no dia, lançamento de valor zero. */
  rule: commissionRuleSchema.nullable(),
})

export const commissionEntryListResponseSchema = z.object({
  month: z.string(),
  entries: z.array(commissionEntrySchema),
  totals: z.object({ baseCents: z.number().int(), commissionCents: z.number().int(), tipCents: z.number().int() }),
})

export const commissionErrorMessages = {
  MEMBERSHIP_NOT_FOUND: 'Vínculo não encontrado.',
  SERVICE_NOT_FOUND: 'Serviço não encontrado nesta barbearia.',
  RULE_NOT_FOUND: 'Regra não encontrada no catálogo desta barbearia.',
  ACTIVATION_NOT_FOUND: 'Ativação não encontrada.',
  INVALID_NAME: 'Dê um nome à regra.',
  INVALID_PERCENTAGE: percentageMessage,
  INVALID_FIXED_AMOUNT: 'Informe um valor maior que zero.',
  INVALID_TIERS: tiersMessage,
  INVALID_DURATION: durationMessage,
  INVALID_WEEKDAYS: weekdaysMessage,
  PROPOSAL_EXPIRED: 'O prazo para responder esta proposta já passou.',
  NOT_PENDING: 'Esta proposta já foi respondida.',
  START_IN_PAST: 'A ativação começa hoje ou depois: o que já foi lançado não é recalculado.',
  INVALID_VALIDITY: 'O fim precisa ser no início da ativação ou depois dele.',
  ALREADY_ENDED: 'Esta ativação já foi encerrada.',
  END_IN_PAST: 'Encerre hoje ou numa data futura.',
  INVALID_MONTH: monthMessage,
  CANNOT_EXTEND: 'Só dá para antecipar o fim; para estender, ative a regra de novo depois.',
} as const

export type CreateCommissionRuleRequest = z.input<typeof createCommissionRuleRequestSchema>
export type ActivateCommissionRuleRequest = z.input<typeof activateCommissionRuleRequestSchema>
export type EndCommissionActivationRequest = z.input<typeof endCommissionActivationRequestSchema>
export type CommissionRule = z.infer<typeof commissionRuleSchema>
export type CommissionActivation = z.infer<typeof commissionActivationSchema>
export type CommissionActivationStatus = z.infer<typeof commissionActivationStatusSchema>
export type CommissionRuleListResponse = z.infer<typeof commissionRuleListResponseSchema>
export type CommissionRuleResponse = z.infer<typeof commissionRuleResponseSchema>
export type CommissionActivationListResponse = z.infer<typeof commissionActivationListResponseSchema>
export type CommissionActivationsResponse = z.infer<typeof commissionActivationsResponseSchema>
export type CommissionActivationResponse = z.infer<typeof commissionActivationResponseSchema>
export type CommissionAcceptance = z.infer<typeof commissionAcceptanceSchema>
export type CommissionProposal = z.infer<typeof commissionProposalSchema>
export type CommissionProposalListResponse = z.infer<typeof commissionProposalListResponseSchema>
export type CommissionEntry = z.infer<typeof commissionEntrySchema>
export type CommissionEntryListResponse = z.infer<typeof commissionEntryListResponseSchema>
export type CommissionEntriesQuery = z.input<typeof commissionEntriesQuerySchema>
