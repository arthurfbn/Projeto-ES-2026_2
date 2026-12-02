import {
  commissionRuleListResponseSchema,
  commissionRuleResponseSchema,
  type CommissionRule,
  type CreateCommissionRuleRequest,
} from '@shavey/contracts'
import { apiDelete, apiGet, apiPost } from '@/lib/http'

const rulesPath = (barbershopId: string, membershipId: string) =>
  `/barbershops/${encodeURIComponent(barbershopId)}/memberships/${encodeURIComponent(membershipId)}/commission-rules`

/** R18: regras do vínculo (visão do gerente). */
export async function fetchCommissionRules(barbershopId: string, membershipId: string, signal?: AbortSignal): Promise<CommissionRule[]> {
  return (await apiGet(rulesPath(barbershopId, membershipId), commissionRuleListResponseSchema, { signal })).rules
}

/** As regras do próprio barbeiro (página do vínculo, só leitura). */
export async function fetchOwnCommissionRules(membershipId: string, signal?: AbortSignal): Promise<CommissionRule[]> {
  const path = `/memberships/${encodeURIComponent(membershipId)}/commission-rules`
  return (await apiGet(path, commissionRuleListResponseSchema, { signal })).rules
}

export async function createCommissionRule(
  barbershopId: string,
  membershipId: string,
  input: CreateCommissionRuleRequest,
): Promise<CommissionRule> {
  return (await apiPost(rulesPath(barbershopId, membershipId), input, commissionRuleResponseSchema)).rule
}

export async function endCommissionRule(
  barbershopId: string,
  membershipId: string,
  ruleId: string,
  validUntil: string,
): Promise<CommissionRule> {
  const path = `${rulesPath(barbershopId, membershipId)}/${encodeURIComponent(ruleId)}/end`
  return (await apiPost(path, { validUntil }, commissionRuleResponseSchema)).rule
}

export function deleteCommissionRule(barbershopId: string, membershipId: string, ruleId: string): Promise<void> {
  return apiDelete(`${rulesPath(barbershopId, membershipId)}/${encodeURIComponent(ruleId)}`)
}
