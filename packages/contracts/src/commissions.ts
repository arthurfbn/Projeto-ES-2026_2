import { z } from 'zod'

/**
 * Regras de comissão do vínculo (spec 003, R18; ADR-0014, ADR-0023). Percentual em pontos-base
 * (100% = 10.000, até duas casas), valores em centavos, vigência em datas de São Paulo (AAAA-MM-DD,
 * inclusivas; fim null = sem fim). A regra não é editada: encerra-se e cria-se outra (decisão de 01/12).
 */

const percentageMessage = 'Informe um percentual de 0 a 100, com até duas casas.'
const dateSchema = z.iso.date('Informe uma data válida.')

export const percentageBpSchema = z
  .number()
  .refine((value) => Number.isInteger(value) && value >= 0 && value <= 10_000, percentageMessage)

export const commissionTierSchema = z
  .object({
    /** Até quanto do faturamento do mês vale esta faixa; null = sem limite (a última). */
    upToCents: z.number().int().positive().nullable(),
    percentageBp: percentageBpSchema,
  })
  .strict()

const tiersMessage = 'Faixas com limites crescentes; a última fica sem limite.'

export const commissionTermsSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('percentage'), percentageBp: percentageBpSchema }).strict(),
  z
    .object({
      kind: z.literal('fixed'),
      fixedCents: z.number().refine((value) => Number.isInteger(value) && value > 0, 'Informe um valor maior que zero.'),
    })
    .strict(),
  z
    .object({ kind: z.literal('tiered'), tiers: z.array(commissionTierSchema).min(1, tiersMessage).max(10, 'Até 10 faixas.') })
    .strict(),
])

const scopeAndValidity = {
  /** null = regra geral (todos os serviços). */
  serviceId: z.uuid().nullable().default(null),
  validFrom: dateSchema,
  validUntil: dateSchema.nullable().default(null),
}

/** POST /barbershops/:barbershopId/memberships/:membershipId/commission-rules (só gerente). */
export const createCommissionRuleRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('percentage'), percentageBp: percentageBpSchema, ...scopeAndValidity }).strict(),
  z
    .object({
      kind: z.literal('fixed'),
      fixedCents: z.number().refine((value) => Number.isInteger(value) && value > 0, 'Informe um valor maior que zero.'),
      ...scopeAndValidity,
    })
    .strict(),
  z
    .object({
      kind: z.literal('tiered'),
      tiers: z.array(commissionTierSchema).min(1, tiersMessage).max(10, 'Até 10 faixas.'),
      ...scopeAndValidity,
    })
    .strict(),
])

/** POST …/commission-rules/:ruleId/end: encerra a regra nesta data (só encurta). */
export const endCommissionRuleRequestSchema = z.object({ validUntil: dateSchema }).strict()

export const commissionRuleStatusSchema = z.enum(['scheduled', 'active', 'ended'])

export const commissionRuleSchema = z.object({
  id: z.uuid(),
  /** null = regra geral. */
  service: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  terms: commissionTermsSchema,
  validFrom: z.string(),
  validUntil: z.string().nullable(),
  status: commissionRuleStatusSchema,
})

/**
 * Lista de regras do vínculo: GET …/memberships/:membershipId/commission-rules (gerente) e
 * GET /memberships/:membershipId/commission-rules (o próprio barbeiro, só leitura).
 */
export const commissionRuleListResponseSchema = z.object({ rules: z.array(commissionRuleSchema) })

export const commissionRuleResponseSchema = z.object({ rule: commissionRuleSchema })

export const commissionErrorMessages = {
  MEMBERSHIP_NOT_FOUND: 'Vínculo não encontrado.',
  SERVICE_NOT_FOUND: 'Serviço não encontrado nesta barbearia.',
  RULE_NOT_FOUND: 'Regra não encontrada.',
  INVALID_PERCENTAGE: percentageMessage,
  INVALID_FIXED_AMOUNT: 'Informe um valor maior que zero.',
  INVALID_TIERS: tiersMessage,
  START_IN_PAST: 'A regra começa hoje ou depois: o que já foi lançado não é recalculado.',
  INVALID_VALIDITY: 'O fim da vigência precisa ser no início ou depois dele.',
  OVERLAPPING_RULE: 'Já existe uma regra deste escopo com vigência que se cruza. Encerre a outra antes.',
  RULE_ENDED: 'Esta regra já foi encerrada.',
  END_IN_PAST: 'Encerre hoje ou numa data futura.',
  CANNOT_EXTEND: 'Só dá para antecipar o fim; para estender, crie uma nova regra.',
  RULE_ALREADY_STARTED: 'Regra que já começou não é excluída: encerre-a.',
} as const

export type CommissionTier = z.infer<typeof commissionTierSchema>
export type CommissionTerms = z.infer<typeof commissionTermsSchema>
export type CreateCommissionRuleRequest = z.input<typeof createCommissionRuleRequestSchema>
export type EndCommissionRuleRequest = z.input<typeof endCommissionRuleRequestSchema>
export type CommissionRule = z.infer<typeof commissionRuleSchema>
export type CommissionRuleStatus = z.infer<typeof commissionRuleStatusSchema>
export type CommissionRuleListResponse = z.infer<typeof commissionRuleListResponseSchema>
export type CommissionRuleResponse = z.infer<typeof commissionRuleResponseSchema>
