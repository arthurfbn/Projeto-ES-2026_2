import { fail, ok, type Result } from '../../../shared/result'
import {
  planRuleCreation,
  planRuleDeletion,
  planRuleEnd,
  ruleStatus,
  saoPauloDate,
  type CreationError,
  type RuleStatus,
  type RuleTerms,
} from '../core/commission-rule'
import type { CommissionPorts, RuleRecord } from './ports'

export type RuleView = Omit<RuleRecord, 'serviceId'> & {
  service: { id: string; name: string } | null
  status: RuleStatus
}

type Scope = { barbershopId: string; membershipId: string }

const today = (ports: CommissionPorts) => saoPauloDate(ports.clock.now())

async function toViews(ports: CommissionPorts, barbershopId: string, rules: RuleRecord[]): Promise<RuleView[]> {
  const serviceIds = [...new Set(rules.flatMap((rule) => (rule.serviceId ? [rule.serviceId] : [])))]
  const names = await ports.catalog.serviceNames({ barbershopId, serviceIds })
  const day = today(ports)
  return rules.map(({ serviceId, ...rule }) => ({
    ...rule,
    service: serviceId ? { id: serviceId, name: names.get(serviceId) ?? '' } : null,
    status: ruleStatus(rule, day),
  }))
}

/** Vínculo desta barbearia; o gerente já foi autorizado na rota. */
async function membershipExists(ports: CommissionPorts, scope: Scope): Promise<boolean> {
  return (await ports.catalog.membershipIn(scope)) !== null
}

/** R18: regras do vínculo, para o gerente. */
export async function listRules(ports: CommissionPorts, scope: Scope): Promise<Result<RuleView[], 'MEMBERSHIP_NOT_FOUND'>> {
  if (!(await membershipExists(ports, scope))) return fail('MEMBERSHIP_NOT_FOUND')
  return ok(await toViews(ports, scope.barbershopId, await ports.rules.listByMembership(scope.membershipId)))
}

/** R18: o barbeiro vê as próprias regras na página do vínculo; para os demais, o vínculo não existe. */
export async function listOwnRules(
  ports: CommissionPorts,
  input: { membershipId: string; userId: string },
): Promise<Result<RuleView[], 'MEMBERSHIP_NOT_FOUND'>> {
  const owner = await ports.catalog.membershipOwner(input.membershipId)
  if (!owner || owner.userId !== input.userId) return fail('MEMBERSHIP_NOT_FOUND')
  return ok(await toViews(ports, owner.barbershopId, await ports.rules.listByMembership(input.membershipId)))
}

/** R18: o gerente cria a regra. Regra por serviço só para serviço desta barbearia. */
export async function createRule(
  ports: CommissionPorts,
  input: Scope & { terms: RuleTerms; serviceId: string | null; validFrom: string; validUntil: string | null },
): Promise<Result<RuleView, CreationError | 'MEMBERSHIP_NOT_FOUND' | 'SERVICE_NOT_FOUND'>> {
  if (!(await membershipExists(ports, input))) return fail('MEMBERSHIP_NOT_FOUND')
  if (input.serviceId) {
    const names = await ports.catalog.serviceNames({ barbershopId: input.barbershopId, serviceIds: [input.serviceId] })
    if (!names.has(input.serviceId)) return fail('SERVICE_NOT_FOUND')
  }

  const plan = planRuleCreation({
    terms: input.terms,
    serviceId: input.serviceId,
    validFrom: input.validFrom,
    validUntil: input.validUntil,
    existing: await ports.rules.listByMembership(input.membershipId),
    today: today(ports),
  })
  if (!plan.ok) return plan

  const created = await ports.rules.create({ barbershopId: input.barbershopId, membershipId: input.membershipId, rule: plan.value })
  if (!created.ok) return created
  const [view] = await toViews(ports, input.barbershopId, [created.value])
  return view ? ok(view) : fail('MEMBERSHIP_NOT_FOUND')
}

type RuleTarget = Scope & { ruleId: string }

async function findRule(ports: CommissionPorts, target: RuleTarget) {
  if (!(await membershipExists(ports, target))) return null
  return ports.rules.findById({ membershipId: target.membershipId, ruleId: target.ruleId })
}

/** Encerrar: define o fim da vigência (hoje ou depois; só encurta). */
export async function endRule(
  ports: CommissionPorts,
  input: RuleTarget & { validUntil: string },
): Promise<Result<RuleView, 'RULE_NOT_FOUND' | 'RULE_ENDED' | 'END_IN_PAST' | 'INVALID_VALIDITY' | 'CANNOT_EXTEND'>> {
  const rule = await findRule(ports, input)
  if (!rule) return fail('RULE_NOT_FOUND')
  const plan = planRuleEnd({ rule, validUntil: input.validUntil, today: today(ports) })
  if (!plan.ok) return plan

  const ended = await ports.rules.end({ ruleId: rule.id, validUntil: plan.value.validUntil })
  const [view] = await toViews(ports, input.barbershopId, [ended])
  return view ? ok(view) : fail('RULE_NOT_FOUND')
}

/** Excluir: só a regra que ainda não começou. */
export async function deleteRule(
  ports: CommissionPorts,
  input: RuleTarget,
): Promise<Result<null, 'RULE_NOT_FOUND' | 'RULE_ALREADY_STARTED'>> {
  const rule = await findRule(ports, input)
  if (!rule) return fail('RULE_NOT_FOUND')
  const plan = planRuleDeletion({ rule, today: today(ports) })
  if (!plan.ok) return plan
  await ports.rules.delete(rule.id)
  return ok(null)
}
