import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import type { SettleChargeRequest } from '@shavey/contracts'
import { fetchBarbershopCharges, fetchOutstandingCharges, settleChargeOnSite, startChargeCheckout } from './api'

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
