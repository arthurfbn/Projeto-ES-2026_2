import {
  commissionActivationListResponseSchema,
  commissionActivationResponseSchema,
  commissionActivationsResponseSchema,
  commissionRuleListResponseSchema,
  commissionRuleResponseSchema,
  type ActivateCommissionRuleRequest,
  type CommissionActivation,
  type CommissionRule,
  type CreateCommissionRuleRequest,
} from '@shavey/contracts'
import { apiGet, apiPost } from '@/lib/http'

const rulesPath = (barbershopId: string) => `/barbershops/${encodeURIComponent(barbershopId)}/commission-rules`

/** R18: catálogo de regras da barbearia (visão do gerente). */
export async function fetchCommissionCatalog(barbershopId: string, signal?: AbortSignal): Promise<CommissionRule[]> {
  return (await apiGet(rulesPath(barbershopId), commissionRuleListResponseSchema, { signal })).rules
}

export async function createCommissionRule(barbershopId: string, input: CreateCommissionRuleRequest): Promise<CommissionRule> {
  return (await apiPost(rulesPath(barbershopId), input, commissionRuleResponseSchema)).rule
}

/** R18a: ativa a regra para um ou vários barbeiros de uma vez. */
export async function activateCommissionRule(
  barbershopId: string,
  ruleId: string,
  input: ActivateCommissionRuleRequest,
) {
  const path = `${rulesPath(barbershopId)}/${encodeURIComponent(ruleId)}/activations`
  return (await apiPost(path, input, commissionActivationsResponseSchema)).activations
}

const activationsPath = (barbershopId: string, membershipId: string) =>
  `/barbershops/${encodeURIComponent(barbershopId)}/memberships/${encodeURIComponent(membershipId)}/commission-activations`

/** Ativações de um barbeiro (gerente). */
export async function fetchCommissionActivations(
  barbershopId: string,
  membershipId: string,
  signal?: AbortSignal,
): Promise<CommissionActivation[]> {
  return (await apiGet(activationsPath(barbershopId, membershipId), commissionActivationListResponseSchema, { signal }))
    .activations
}

/** As ativações do próprio barbeiro (página do vínculo, só leitura). */
export async function fetchOwnCommissionActivations(membershipId: string, signal?: AbortSignal): Promise<CommissionActivation[]> {
  const path = `/memberships/${encodeURIComponent(membershipId)}/commission-activations`
  return (await apiGet(path, commissionActivationListResponseSchema, { signal })).activations
}

export async function endCommissionActivation(
  barbershopId: string,
  activationId: string,
  endsOn: string,
): Promise<CommissionActivation> {
  const path = `/barbershops/${encodeURIComponent(barbershopId)}/commission-activations/${encodeURIComponent(activationId)}/end`
  return (await apiPost(path, { endsOn }, commissionActivationResponseSchema)).activation
}
