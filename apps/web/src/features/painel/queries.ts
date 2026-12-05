import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import type { BarberDashboardQuery } from '@shavey/contracts'
import { fetchBarberDashboard } from './api'

export function useBarberDashboard(query: MaybeRefOrGetter<BarberDashboardQuery>) {
  return useQuery({
    queryKey: computed(() => ['dashboard', 'barber', toValue(query)] as const),
    queryFn: ({ signal }) => fetchBarberDashboard(toValue(query), signal),
  })
}
