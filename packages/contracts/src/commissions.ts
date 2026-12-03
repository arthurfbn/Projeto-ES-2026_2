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
