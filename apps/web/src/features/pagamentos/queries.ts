import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import type { AcceptDisputeRequest, CreateBlockRequest, OpenDisputeRequest, SettleChargeRequest } from '@shavey/contracts'
import {
  createClientBlock,
  decideDispute,
  fetchChargeDisputes,
  openDispute,
  fetchBarbershopCharges,
  fetchClientBlocks,
  fetchOutstandingCharges,
  removeClientBlock,
  settleChargeOnSite,
  startChargeCheckout,
} from './api'

/** Chave raiz das cobranças: quitar invalida a do cliente e a da barbearia. */
export const outstandingChargesQueryKey = ['outstanding-charges'] as const

/** Só para quem entrou (`enabled`). Enquanto a quitação online processa, recarrega sozinho. */
export function useOutstandingCharges(enabled: MaybeRefOrGetter<boolean>, polling: MaybeRefOrGetter<boolean> = false) {
  return useQuery({
    queryKey: [...outstandingChargesQueryKey, 'mine'] as const,
    queryFn: ({ signal }) => fetchOutstandingCharges(signal),
    enabled: computed(() => toValue(enabled)),
    refetchInterval: computed(() => (toValue(polling) ? 3000 : false)),
  })
}

export function useChargeCheckout() {
  return useMutation({ mutationFn: (chargeId: string) => startChargeCheckout(chargeId) })
}

export function useBarbershopCharges(barbershopId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => [...outstandingChargesQueryKey, 'barbershop', toValue(barbershopId)] as const),
    queryFn: ({ signal }) => fetchBarbershopCharges(toValue(barbershopId), signal),
  })
}

export function useSettleCharge(barbershopId: MaybeRefOrGetter<string>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ chargeId, ...input }: SettleChargeRequest & { chargeId: string }) =>
      settleChargeOnSite(toValue(barbershopId), chargeId, input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: outstandingChargesQueryKey }),
  })
}

const blocksKey = (barbershopId: string) => ['client-blocks', barbershopId] as const

export function useClientBlocks(barbershopId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => blocksKey(toValue(barbershopId))),
    queryFn: ({ signal }) => fetchClientBlocks(toValue(barbershopId), signal),
  })
}

/** R10: bloquear e desbloquear recarregam a lista de bloqueios. */
export function useBlockMutations(barbershopId: MaybeRefOrGetter<string>) {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: blocksKey(toValue(barbershopId)) })
  return {
    block: useMutation({
      mutationFn: (input: CreateBlockRequest) => createClientBlock(toValue(barbershopId), input),
      onSuccess: refresh,
    }),
    unblock: useMutation({
      mutationFn: (blockId: string) => removeClientBlock(toValue(barbershopId), blockId),
      onSettled: refresh,
    }),
  }
}

/** R12: contestar recarrega as cobranças do cliente (a cobrança passa a mostrar "em análise"). */
export function useOpenDispute() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ chargeId, ...input }: OpenDisputeRequest & { chargeId: string }) => openDispute(chargeId, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: outstandingChargesQueryKey }),
  })
}

const disputesKey = (barbershopId: string) => ['charge-disputes', barbershopId] as const

export function useChargeDisputes(barbershopId: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => disputesKey(toValue(barbershopId))),
    queryFn: ({ signal }) => fetchChargeDisputes(toValue(barbershopId), signal),
  })
}

/** R12: decidir recarrega as contestações e as cobranças (aceita quita a cobrança). */
export function useDisputeDecision(barbershopId: MaybeRefOrGetter<string>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (
      input: { disputeId: string } & ({ action: 'accept'; body: AcceptDisputeRequest } | { action: 'reject' }),
    ) => decideDispute(toValue(barbershopId), input.disputeId, input),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: disputesKey(toValue(barbershopId)) })
      await queryClient.invalidateQueries({ queryKey: outstandingChargesQueryKey })
    },
  })
}
