import { fail, ok, type Result } from '../../../shared/result'
import { FULL_PERCENTAGE_BP, type Tier } from './tiered-commission'

/**
 * Regra de comissão do **catálogo da barbearia** (spec 003, R18; ADR-0014, ADR-0023, ADR-0025):
 * nome, tipo, escopo (geral ou por serviço) e duração em dias (ou sem fim). A regra não é editada e
 * não paga ninguém sozinha: vale quando é **ativada** para um barbeiro (ver `activation.ts`).
 */

export type RuleTerms =
  | { kind: 'percentage'; percentageBp: number }
  | { kind: 'fixed'; fixedCents: number }
  | { kind: 'tiered'; tiers: Tier[] }

export type TermsError = 'INVALID_PERCENTAGE' | 'INVALID_FIXED_AMOUNT' | 'INVALID_TIERS'
export type RuleError = TermsError | 'INVALID_NAME' | 'INVALID_DURATION'

export type NewCatalogRule = {
  name: string
  terms: RuleTerms
  /** null = geral (todos os serviços). */
  serviceId: string | null
  /** null = sem fim; senão, quantos dias cada ativação dura. */
  durationDays: number | null
}

const isPercentage = (bp: number) => Number.isInteger(bp) && bp >= 0 && bp <= FULL_PERCENTAGE_BP

/** R18: percentual 0–100% (até duas casas); fixa > 0; escalonada com limites crescentes e a última sem limite. */
export function checkRuleTerms(terms: RuleTerms): Result<RuleTerms, TermsError> {
  if (terms.kind === 'percentage') return isPercentage(terms.percentageBp) ? ok(terms) : fail('INVALID_PERCENTAGE')
  if (terms.kind === 'fixed') {
    return Number.isInteger(terms.fixedCents) && terms.fixedCents > 0 ? ok(terms) : fail('INVALID_FIXED_AMOUNT')
  }

  const { tiers } = terms
  const last = tiers[tiers.length - 1]
  if (!last || last.upToCents !== null) return fail('INVALID_TIERS')
  let previous = 0
  for (const tier of tiers.slice(0, -1)) {
    const limit = tier.upToCents
    if (limit === null || !Number.isInteger(limit) || limit <= previous) return fail('INVALID_TIERS')
    previous = limit
  }
  if (!tiers.every((tier) => isPercentage(tier.percentageBp))) return fail('INVALID_PERCENTAGE')
  return ok(terms)
}

/** R18: a regra entra no catálogo da barbearia; quem a aplica a um barbeiro é a ativação. */
export function planCatalogRule(input: {
  name: string
  terms: RuleTerms
  serviceId: string | null
  durationDays: number | null
}): Result<NewCatalogRule, RuleError> {
  const name = input.name.trim()
  if (!name) return fail('INVALID_NAME')
  const terms = checkRuleTerms(input.terms)
  if (!terms.ok) return terms
  const { durationDays } = input
  if (durationDays !== null && (!Number.isInteger(durationDays) || durationDays < 1)) return fail('INVALID_DURATION')

  return ok({ name, terms: terms.value, serviceId: input.serviceId, durationDays })
}
