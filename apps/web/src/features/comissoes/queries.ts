import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import type { ActivateCommissionRuleRequest, CreateCommissionRuleRequest } from '@shavey/contracts'
import {
  activateCommissionRule,
  createCommissionRule,
  endCommissionActivation,
  fetchCommissionActivations,
  fetchCommissionCatalog,
  fetchCommissionEntries,
  fetchOwnCommissionActivations,
  answerCommissionProposal,
  fetchCommissionProposals,
} from './api'

/** Chave raiz das comissões de uma barbearia: ativar invalida catálogo e ativações de uma vez. */
export const commissionsQueryKey = (barbershopId: string) => ['barbershops', barbershopId, 'commissions'] as const

export function useCommissionCatalog(barbershopId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => [...commissionsQueryKey(toValue(barbershopId)), 'catalog'] as const),
    queryFn: ({ signal }) => fetchCommissionCatalog(toValue(barbershopId), signal),
  })
}

export function useCommissionActivations(barbershopId: MaybeRefOrGetter<string>, membershipId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => [...commissionsQueryKey(toValue(barbershopId)), 'activations', toValue(membershipId)] as const),
    queryFn: ({ signal }) => fetchCommissionActivations(toValue(barbershopId), toValue(membershipId), signal),
  })
}

/** Página do vínculo: as ativações do próprio barbeiro. */
export function useOwnCommissionActivations(membershipId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => ['memberships', toValue(membershipId), 'commission-activations'] as const),
    queryFn: ({ signal }) => fetchOwnCommissionActivations(toValue(membershipId), signal),
  })
}

export function useCommissionMutations(barbershopId: MaybeRefOrGetter<string>) {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: commissionsQueryKey(toValue(barbershopId)) })

  return {
    createRule: useMutation({
      mutationFn: (input: CreateCommissionRuleRequest) => createCommissionRule(toValue(barbershopId), input),
      onSuccess: refresh,
    }),
    activate: useMutation({
      mutationFn: ({ ruleId, ...input }: ActivateCommissionRuleRequest & { ruleId: string }) =>
        activateCommissionRule(toValue(barbershopId), ruleId, input),
      onSuccess: refresh,
    }),
    end: useMutation({
      mutationFn: ({ activationId, endsOn }: { activationId: string; endsOn: string }) =>
        endCommissionActivation(toValue(barbershopId), activationId, endsOn),
      // Mesmo se falhar (já encerrada, por exemplo), recarrega para mostrar o estado atual.
      onSettled: refresh,
    }),
  }
}

/** R21: lançamentos do mês; com `barbershopId`, a visão do gerente. */
export function useCommissionEntries(input: {
  membershipId: MaybeRefOrGetter<string>
  barbershopId?: MaybeRefOrGetter<string>
  month: MaybeRefOrGetter<string>
}) {
  return useQuery({
    queryKey: computed(
      () => ['memberships', toValue(input.membershipId), 'commission-entries', toValue(input.month), toValue(input.barbershopId) ?? 'own'] as const,
    ),
    queryFn: ({ signal }) =>
      fetchCommissionEntries(
        {
          membershipId: toValue(input.membershipId),
          month: toValue(input.month),
          ...(input.barbershopId ? { barbershopId: toValue(input.barbershopId) } : {}),
        },
        signal,
      ),
  })
}

const proposalsKey = ['commission-proposals'] as const

/** R18c: propostas pendentes do barbeiro (Início). Só para quem atende em alguma barbearia. */
export function useCommissionProposals(enabled: MaybeRefOrGetter<boolean>) {
  return useQuery({
    queryKey: proposalsKey,
    queryFn: ({ signal }) => fetchCommissionProposals(signal),
    enabled: computed(() => toValue(enabled)),
  })
}

/** R18b: responder atualiza as propostas e as ativações do vínculo. */
export function useAnswerCommissionProposal() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ activationId, accept }: { activationId: string; accept: boolean }) =>
      answerCommissionProposal(activationId, accept),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: proposalsKey })
      await queryClient.invalidateQueries({ queryKey: ['memberships'] })
    },
  })
}
