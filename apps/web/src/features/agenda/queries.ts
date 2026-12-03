import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import type { CompleteAppointmentRequest } from '@shavey/contracts'
import { changeAttendance, fetchBarbershopSchedule, fetchMyAppointments, fetchRecentBarbershops } from './api'

/** Chave raiz da Agenda: agendar (ou mudar status) invalida tudo que começa com ela. */
export const scheduleQueryKey = ['schedule'] as const

export function useMyAppointments(onlyClient: MaybeRefOrGetter<boolean>) {
  return useQuery({
    queryKey: computed(() => [...scheduleQueryKey, 'mine', toValue(onlyClient)] as const),
    queryFn: ({ signal }) => fetchMyAppointments(toValue(onlyClient), signal),
  })
}

/** Só para quem entrou (`enabled`): visitante não tem Recentes. */
export function useRecentBarbershops(enabled: MaybeRefOrGetter<boolean>) {
  return useQuery({
    queryKey: [...scheduleQueryKey, 'recent'] as const,
    queryFn: ({ signal }) => fetchRecentBarbershops(signal),
    enabled: computed(() => toValue(enabled)),
  })
}

export function useBarbershopSchedule(barbershopId: MaybeRefOrGetter<string>, date: MaybeRefOrGetter<string>) {
  return useQuery({
    queryKey: computed(() => [...scheduleQueryKey, 'barbershop', toValue(barbershopId), toValue(date)] as const),
    queryFn: ({ signal }) => fetchBarbershopSchedule(toValue(barbershopId), toValue(date), signal),
  })
}

/** R13, R14: muda o estado do agendamento; a Agenda e a agenda da barbearia recarregam. */
export function useAttendance(appointmentId: MaybeRefOrGetter<string>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { action: 'start' | 'no-show' | 'complete'; body?: CompleteAppointmentRequest }) =>
      changeAttendance(toValue(appointmentId), input.action, input.body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: scheduleQueryKey }),
  })
}
