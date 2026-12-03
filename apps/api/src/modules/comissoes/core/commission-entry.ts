import { effectiveActivationAt, type Activation } from './activation'
import type { RuleTerms } from './catalog-rule'
import { percentageOf, tieredCommission } from './tiered-commission'

/**
 * Lançamento de comissão (spec 003, R19, R20; ADR-0014, ADR-0025): ao concluir um atendimento pago,
 * a regra sai da ativação que vale naquele dia (precedência em `activation.ts`). Base = preço
 * congelado, sem gorjeta. Sem ativação, o lançamento é zero e "sem regra".
 */

export type CommissionPlan = {
  /** null = "sem regra" (R20). */
  activationId: string | null
  ruleId: string | null
  commissionCents: number
}

/**
 * Faturamento do mês do barbeiro na barbearia **antes** deste atendimento: em todos os serviços
 * (escalonada geral) e só no serviço do atendimento (escalonada por serviço).
 */
export type MonthToDate = { allServicesCents: number; serviceCents: number }

function commissionFor(terms: RuleTerms, baseCents: number, monthToDateCents: number): number {
  if (terms.kind === 'percentage') return percentageOf(baseCents, terms.percentageBp)
  if (terms.kind === 'fixed') return terms.fixedCents
  return tieredCommission({ tiers: terms.tiers, monthToDateCents, amountCents: baseCents })
}

export function planCommissionEntry(input: {
  activations: ReadonlyArray<Activation & { rule: { id: string; terms: RuleTerms } }>
  /** Data do atendimento no calendário de São Paulo (AAAA-MM-DD). */
  attendedOn: string
  serviceId: string
  baseCents: number
  monthToDate: MonthToDate
}): CommissionPlan {
  const winner = effectiveActivationAt({
    activations: input.activations,
    date: input.attendedOn,
    serviceId: input.serviceId,
  })
  if (!winner) return { activationId: null, ruleId: null, commissionCents: 0 }

  const monthToDateCents =
    winner.serviceId === null ? input.monthToDate.allServicesCents : input.monthToDate.serviceCents
  return {
    activationId: winner.id,
    ruleId: winner.rule.id,
    commissionCents: commissionFor(winner.rule.terms, input.baseCents, monthToDateCents),
  }
}
