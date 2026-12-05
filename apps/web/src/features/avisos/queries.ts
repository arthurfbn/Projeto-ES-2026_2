import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { fetchNotices, markNoticesRead } from './api'

export const noticesQueryKey = ['notices'] as const

/** Contador da navbar e lista de avisos; recarrega de tempos em tempos enquanto a aba está aberta. */
export function useNotices(enabled: MaybeRefOrGetter<boolean> = true) {
  return useQuery({
    queryKey: noticesQueryKey,
    queryFn: ({ signal }) => fetchNotices(signal),
    enabled: computed(() => toValue(enabled)),
    refetchInterval: 60_000,
  })
}

export function useMarkNoticesRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: markNoticesRead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: noticesQueryKey }),
  })
}
