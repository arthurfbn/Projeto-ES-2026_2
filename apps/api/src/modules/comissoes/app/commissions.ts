import { fail, ok, type Result } from '../../../shared/result'
import {
  activationStatus,
  effectiveActivationAt,
  planActivation,
  planActivationEnd,
  saoPauloDate,
  type ActivationStatus,
} from '../core/activation'
import { planCatalogRule, type RuleError, type RuleTerms } from '../core/catalog-rule'
import type { ActivationRecord, CommissionPorts, RuleRecord } from './ports'

export type RuleView = Omit<RuleRecord, 'serviceId'> & { service: { id: string; name: string } | null }

export type ActivationView = {
  id: string
  rule: RuleView
  startsOn: string
  endsOn: string | null
  status: ActivationStatus
  /** Das que valem hoje no mesmo escopo, é esta que vence pela precedência (ADR-0025). */
  effective: boolean
}

const today = (ports: CommissionPorts) => saoPauloDate(ports.clock.now())

export async function toRuleViews(ports: CommissionPorts, barbershopId: string, rules: RuleRecord[]): Promise<RuleView[]> {
  const serviceIds = [...new Set(rules.flatMap((rule) => (rule.serviceId ? [rule.serviceId] : [])))]
  const names = await ports.catalog.serviceNames({ barbershopId, serviceIds })
  return rules.map(({ serviceId, ...rule }) => ({
    ...rule,
    service: serviceId ? { id: serviceId, name: names.get(serviceId) ?? '' } : null,
  }))
}

/**
 * Marca, em cada escopo (geral e por serviço), qual ativação vence hoje: é a que o atendimento de
 * hoje usaria (ADR-0025). As outras continuam listadas, com a sua situação.
 */
async function toActivationViews(
  ports: CommissionPorts,
  barbershopId: string,
  activations: ActivationRecord[],
): Promise<ActivationView[]> {
  const day = today(ports)
  const rules = await toRuleViews(ports, barbershopId, activations.map((activation) => activation.rule))
  // A disputa é dentro de um barbeiro e de um escopo: a lista pode trazer vários barbeiros (ativação em lote).
  const scopeKey = (activation: ActivationRecord) => `${activation.membershipId}|${activation.serviceId ?? ''}`
  const effectiveIds = new Set(
    [...new Set(activations.map(scopeKey))].flatMap((key) => {
      const sameScope = activations.filter((activation) => scopeKey(activation) === key)
      const winner = effectiveActivationAt({
        activations: sameScope,
        date: day,
        serviceId: sameScope[0]?.serviceId ?? '',
      })
      return winner ? [winner.id] : []
    }),
  )

  return activations.map((activation, index) => ({
    id: activation.id,
    rule: rules[index] ?? { ...activation.rule, service: null },
    startsOn: activation.startsOn,
    endsOn: activation.endsOn,
    status: activationStatus(activation, day),
    effective: effectiveIds.has(activation.id),
  }))
}

type Scope = { barbershopId: string }

/** R18: catálogo de regras da barbearia (visão do gerente). */
export async function listCatalog(ports: CommissionPorts, barbershopId: string): Promise<RuleView[]> {
  return toRuleViews(ports, barbershopId, await ports.commissions.listRules(barbershopId))
}

/** R18: o gerente cadastra a regra no catálogo. Regra por serviço só para serviço desta barbearia. */
export async function createRule(
  ports: CommissionPorts,
  input: Scope & {
    name: string
    terms: RuleTerms
    serviceId: string | null
    durationDays: number | null
    weekdays: readonly number[]
  },
): Promise<Result<RuleView, RuleError | 'SERVICE_NOT_FOUND'>> {
  if (input.serviceId) {
    const names = await ports.catalog.serviceNames({ barbershopId: input.barbershopId, serviceIds: [input.serviceId] })
    if (!names.has(input.serviceId)) return fail('SERVICE_NOT_FOUND')
  }
  const plan = planCatalogRule(input)
  if (!plan.ok) return plan

  const created = await ports.commissions.createRule({ barbershopId: input.barbershopId, rule: plan.value })
  const [view] = await toRuleViews(ports, input.barbershopId, [created])
  return view ? ok(view) : fail('SERVICE_NOT_FOUND')
}

export type ActivationWithBarber = ActivationView & { barber: { name: string } }

/** R18a: o gerente ativa uma regra do catálogo para um ou vários barbeiros de uma vez (CA13b). */
export async function activateRule(
  ports: CommissionPorts,
  input: Scope & { ruleId: string; membershipIds: string[]; startsOn: string },
): Promise<Result<ActivationWithBarber[], 'RULE_NOT_FOUND' | 'MEMBERSHIP_NOT_FOUND' | 'START_IN_PAST'>> {
  const rule = await ports.commissions.findRule({ barbershopId: input.barbershopId, ruleId: input.ruleId })
  if (!rule) return fail('RULE_NOT_FOUND')

  const wanted = [...new Set(input.membershipIds)]
  const memberships = await ports.catalog.membershipsIn({ barbershopId: input.barbershopId, membershipIds: wanted })
  if (memberships.length !== wanted.length) return fail('MEMBERSHIP_NOT_FOUND')

  const plan = planActivation({ durationDays: rule.durationDays, startsOn: input.startsOn, today: today(ports) })
  if (!plan.ok) return plan

  const created = await ports.commissions.activate({
    barbershopId: input.barbershopId,
    ruleId: rule.id,
    startsOn: plan.value.startsOn,
    endsOn: plan.value.endsOn,
    membershipIds: memberships.map((membership) => membership.id),
  })
  const [views, names] = await Promise.all([
    toActivationViews(ports, input.barbershopId, created),
    ports.users.findNamesByIds(memberships.map((membership) => membership.userId)),
  ])
  const barberOf = new Map(memberships.map((membership) => [membership.id, names.get(membership.userId) ?? '']))
  return ok(
    views.map((view, index) => ({ ...view, barber: { name: barberOf.get(created[index]?.membershipId ?? '') ?? '' } })),
  )
}

/** R18a: ativações de um barbeiro, para o gerente. */
export async function listActivations(
  ports: CommissionPorts,
  input: Scope & { membershipId: string },
): Promise<Result<ActivationView[], 'MEMBERSHIP_NOT_FOUND'>> {
  const memberships = await ports.catalog.membershipsIn({
    barbershopId: input.barbershopId,
    membershipIds: [input.membershipId],
  })
  if (memberships.length === 0) return fail('MEMBERSHIP_NOT_FOUND')
  return ok(await toActivationViews(ports, input.barbershopId, await ports.commissions.listActivations(input.membershipId)))
}

/** R18a: o barbeiro vê as próprias ativações; para os demais, o vínculo não existe. */
export async function listOwnActivations(
  ports: CommissionPorts,
  input: { membershipId: string; userId: string },
): Promise<Result<ActivationView[], 'MEMBERSHIP_NOT_FOUND'>> {
  const owner = await ports.catalog.membershipOwner(input.membershipId)
  if (!owner || owner.userId !== input.userId) return fail('MEMBERSHIP_NOT_FOUND')
  return ok(
    await toActivationViews(ports, owner.barbershopId, await ports.commissions.listActivations(input.membershipId)),
  )
}

/** R18a: encerrar uma ativação antes do fim previsto (só encurta). */
export async function endActivation(
  ports: CommissionPorts,
  input: Scope & { activationId: string; endsOn: string },
): Promise<
  Result<ActivationView, 'ACTIVATION_NOT_FOUND' | 'ALREADY_ENDED' | 'END_IN_PAST' | 'INVALID_VALIDITY' | 'CANNOT_EXTEND'>
> {
  const activation = await ports.commissions.findActivation({
    barbershopId: input.barbershopId,
    activationId: input.activationId,
  })
  if (!activation) return fail('ACTIVATION_NOT_FOUND')

  const plan = planActivationEnd({ activation, endsOn: input.endsOn, today: today(ports) })
  if (!plan.ok) return plan

  const ended = await ports.commissions.endActivation({ activationId: activation.id, endsOn: plan.value.endsOn })
  const [view] = await toActivationViews(ports, input.barbershopId, [ended])
  return view ? ok(view) : fail('ACTIVATION_NOT_FOUND')
}
