import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { fetchOutstandingCharges } from './api'

/** Chave das cobranças em aberto: quitar (#67) invalida. */
export const outstandingChargesQueryKey = ['outstanding-charges'] as const

/** Só para quem entrou (`enabled`). */
export function useOutstandingCharges(enabled: MaybeRefOrGetter<boolean>) {
  return useQuery({
    queryKey: outstandingChargesQueryKey,
    queryFn: ({ signal }) => fetchOutstandingCharges(signal),
    enabled: computed(() => toValue(enabled)),
  })
}
