import { fail, ok, type Result } from '../../../shared/result'
import { FULL_PERCENTAGE_BP, type Tier } from './tiered-commission'

/**
 * Regra de comissão (spec 003, R18; ADR-0014, ADR-0023; CONTEXT.md). Percentual, fixa ou escalonada,
 * geral (`serviceId` null) ou por serviço, com vigência em datas de São Paulo (AAAA-MM-DD, inclusivas;
 * fim null = sem fim). Decisão de 01/12: a regra não é editada. O gerente encerra (define o fim) e cria
 * outra; só exclui a que ainda não começou.
 */

export type RuleTerms =
  | { kind: 'percentage'; percentageBp: number }
  | { kind: 'fixed'; fixedCents: number }
  | { kind: 'tiered'; tiers: Tier[] }

export type RuleScope = { serviceId: string | null }
export type Validity = { validFrom: string; validUntil: string | null }

/** O que o core precisa saber de uma regra já gravada. */
export type ExistingRule = { id: string } & RuleScope & Validity

export type TermsError = 'INVALID_PERCENTAGE' | 'INVALID_FIXED_AMOUNT' | 'INVALID_TIERS'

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

/** Vigências fechadas e inclusivas se cruzam; fim null = sem fim. Datas AAAA-MM-DD comparam como texto. */
function overlaps(a: Validity, b: Validity): boolean {
  const aEndsBeforeB = a.validUntil !== null && a.validUntil < b.validFrom
  const bEndsBeforeA = b.validUntil !== null && b.validUntil < a.validFrom
  return !aEndsBeforeB && !bEndsBeforeA
}

export type NewRule = { terms: RuleTerms } & RuleScope & Validity

export type CreationError = TermsError | 'START_IN_PAST' | 'INVALID_VALIDITY' | 'OVERLAPPING_RULE'

/**
 * R18: cria a regra no vínculo. Começa hoje ou depois (o que já foi lançado não é recalculado) e não
 * cruza a vigência de outra regra do mesmo escopo (a geral com a geral; a do serviço com a do mesmo serviço).
 */
export function planRuleCreation(input: {
  terms: RuleTerms
  serviceId: string | null
  validFrom: string
  validUntil: string | null
  existing: readonly ExistingRule[]
  today: string
}): Result<NewRule, CreationError> {
  const terms = checkRuleTerms(input.terms)
  if (!terms.ok) return terms
  if (input.validFrom < input.today) return fail('START_IN_PAST')
  const validity = { validFrom: input.validFrom, validUntil: input.validUntil }
  if (validity.validUntil !== null && validity.validUntil < validity.validFrom) return fail('INVALID_VALIDITY')

  const sameScope = input.existing.filter((rule) => rule.serviceId === input.serviceId)
  if (sameScope.some((rule) => overlaps(rule, validity))) return fail('OVERLAPPING_RULE')

  return ok({ terms: terms.value, serviceId: input.serviceId, ...validity })
}

export type RuleStatus = 'scheduled' | 'active' | 'ended'

export function ruleStatus(rule: Validity, today: string): RuleStatus {
  if (rule.validFrom > today) return 'scheduled'
  if (rule.validUntil !== null && rule.validUntil < today) return 'ended'
  return 'active'
}

/** Encerrar: o novo fim é hoje ou depois, não antes do início, e só encurta a vigência (nunca estende). */
export function planRuleEnd(input: {
  rule: ExistingRule
  validUntil: string
  today: string
}): Result<{ validUntil: string }, 'RULE_ENDED' | 'END_IN_PAST' | 'INVALID_VALIDITY' | 'CANNOT_EXTEND'> {
  const { rule, validUntil, today } = input
  if (ruleStatus(rule, today) === 'ended') return fail('RULE_ENDED')
  if (validUntil < today) return fail('END_IN_PAST')
  if (validUntil < rule.validFrom) return fail('INVALID_VALIDITY')
  if (rule.validUntil !== null && validUntil > rule.validUntil) return fail('CANNOT_EXTEND')
  return ok({ validUntil })
}

/** Excluir: só a regra que ainda não começou (nenhum atendimento pode tê-la usado). */
export function planRuleDeletion(input: { rule: ExistingRule; today: string }): Result<null, 'RULE_ALREADY_STARTED'> {
  return ruleStatus(input.rule, input.today) === 'scheduled' ? ok(null) : fail('RULE_ALREADY_STARTED')
}

const saoPauloDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Data do calendário de São Paulo (AAAA-MM-DD) de um instante. */
export function saoPauloDate(instant: Date): string {
  return saoPauloDay.format(instant)
}
