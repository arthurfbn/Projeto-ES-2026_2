import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import type { CreateCommissionRuleRequest } from '@shavey/contracts'
import {
  createCommissionRule,
  deleteCommissionRule,
  endCommissionRule,
  fetchCommissionRules,
  fetchOwnCommissionRules,
} from './api'

export const commissionRulesQueryKey = (barbershopId: string, membershipId: string) =>
  ['barbershops', barbershopId, 'memberships', membershipId, 'commission-rules'] as const

/** R18: regras do vínculo (gerente). */
export function useCommissionRules(barbershopId: MaybeRefOrGetter<string>, membershipId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => commissionRulesQueryKey(toValue(barbershopId), toValue(membershipId))),
    queryFn: ({ signal }) => fetchCommissionRules(toValue(barbershopId), toValue(membershipId), signal),
  })
}

/** Regras do próprio barbeiro, na página do vínculo. */
export function useOwnCommissionRules(membershipId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => ['memberships', toValue(membershipId), 'commission-rules'] as const),
    queryFn: ({ signal }) => fetchOwnCommissionRules(toValue(membershipId), signal),
  })
}

/** Criar, encerrar e excluir recarregam a lista do vínculo. */
export function useCommissionRuleMutations(barbershopId: MaybeRefOrGetter<string>, membershipId: MaybeRefOrGetter<string>) {
  const queryClient = useQueryClient()
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: commissionRulesQueryKey(toValue(barbershopId), toValue(membershipId)) })

  return {
    create: useMutation({
      mutationFn: (input: CreateCommissionRuleRequest) =>
        createCommissionRule(toValue(barbershopId), toValue(membershipId), input),
      onSuccess: refresh,
    }),
    end: useMutation({
      mutationFn: ({ ruleId, validUntil }: { ruleId: string; validUntil: string }) =>
        endCommissionRule(toValue(barbershopId), toValue(membershipId), ruleId, validUntil),
      onSettled: refresh,
    }),
    remove: useMutation({
      mutationFn: (ruleId: string) => deleteCommissionRule(toValue(barbershopId), toValue(membershipId), ruleId),
      onSettled: refresh,
    }),
  }
}
