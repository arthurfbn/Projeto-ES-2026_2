import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import type { CompleteAppointmentRequest, CreateClosureRequest, ReviewRequest } from '@shavey/contracts'
import {
  answerProposal,
  cancelAppointment,
  changeAttendance,
  changeSchedule,
  createClosure,
  fetchBarbershopSchedule,
  fetchCancellationPreview,
  fetchClosures,
  fetchMyAppointments,
  fetchRecentBarbershops,
  removeClosure,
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

/** Spec 004, R4: prévia do cancelamento, só quando a pessoa abre a confirmação. */
export function useCancellationPreview(appointmentId: MaybeRefOrGetter<string>, enabled: MaybeRefOrGetter<boolean>) {
  return useQuery({
    queryKey: computed(() => ['cancellation-preview', toValue(appointmentId)] as const),
    queryFn: ({ signal }) => fetchCancellationPreview(toValue(appointmentId), signal),
    enabled: computed(() => toValue(enabled)),
    staleTime: 0,
  })
}

/** Spec 004, R1: cancelar atualiza a Agenda, a agenda da barbearia e os horários livres. */
export function useCancelAppointment(appointmentId: MaybeRefOrGetter<string>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => cancelAppointment(toValue(appointmentId)),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: scheduleQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['slots'] }),
      ])
    },
  })
}

export const closuresQueryKey = ['schedule-closures'] as const

/** Spec 004, R13: só busca para quem tem vínculo de barbeiro. */
export function useClosures(enabled: MaybeRefOrGetter<boolean>) {
  return useQuery({
    queryKey: closuresQueryKey,
    queryFn: ({ signal }) => fetchClosures(signal),
    enabled: computed(() => toValue(enabled)),
  })
}

/** Fechar ou reabrir muda a Agenda, a agenda da barbearia e os horários livres. */
function useClosureMutation<T, R>(mutationFn: (input: T) => Promise<R>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: closuresQueryKey }),
        queryClient.invalidateQueries({ queryKey: scheduleQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['slots'] }),
      ])
    },
  })
}

export const useCreateClosure = () => useClosureMutation((input: CreateClosureRequest) => createClosure(input))
export const useRemoveClosure = () => useClosureMutation((closureId: string) => removeClosure(closureId))

/** Remarcar, propor, aceitar ou recusar mudam a Agenda, a agenda da barbearia e os horários livres. */
function useScheduleChange<T>(mutationFn: (input: T) => Promise<unknown>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: scheduleQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['slots'] }),
      ])
    },
  })
}

export const useChangeSchedule = (appointmentId: MaybeRefOrGetter<string>, mode: 'reschedule' | 'reschedule-proposal') =>
  useScheduleChange((startsAt: string) => changeSchedule(toValue(appointmentId), mode, startsAt))

export const useAnswerProposal = (appointmentId: MaybeRefOrGetter<string>) =>
  useScheduleChange((accept: boolean) => answerProposal(toValue(appointmentId), accept))
