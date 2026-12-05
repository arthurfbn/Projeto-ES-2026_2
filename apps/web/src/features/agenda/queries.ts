import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import type { CompleteAppointmentRequest, ReviewRequest } from '@shavey/contracts'
import {
  changeAttendance,
  fetchBarbershopSchedule,
  fetchMyAppointments,
  fetchRecentBarbershops,
  reviewAppointment,
} from './api'

/** Chave raiz da Agenda: agendar (ou mudar status) invalida tudo que começa com ela. */
export const scheduleQueryKey = ['schedule'] as const

export function useMyAppointments(onlyClient: MaybeRefOrGetter<boolean>, past: MaybeRefOrGetter<boolean> = false) {
  return useQuery({
    queryKey: computed(() => [...scheduleQueryKey, 'mine', toValue(onlyClient), toValue(past)] as const),
    queryFn: ({ signal }) => fetchMyAppointments({ onlyClient: toValue(onlyClient), past: toValue(past) }, signal),
  })
}

/** R19: avaliar recarrega a Agenda, que passa a mostrar a nota. */
export function useReview(appointmentId: MaybeRefOrGetter<string>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: ReviewRequest) => reviewAppointment(toValue(appointmentId), input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: scheduleQueryKey }),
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
