import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import type { CreateBlockRequest, SettleChargeRequest } from '@shavey/contracts'
import {
  createClientBlock,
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
