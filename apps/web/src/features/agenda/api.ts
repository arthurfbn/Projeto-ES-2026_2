import {
  attendanceResponseSchema,
  rescheduleResponseSchema,
  type RescheduleResponse,
  closureListResponseSchema,
  createClosureResponseSchema,
  type Closure,
  type CreateClosureRequest,
  type CreateClosureResponse,
  cancelAppointmentResponseSchema,
  cancellationPreviewResponseSchema,
  type CancelAppointmentResponse,
  type Cancellation,
  type AttendanceResponse,
  type CompleteAppointmentRequest,
  barbershopScheduleResponseSchema,
  myAppointmentsResponseSchema,
  recentBarbershopsResponseSchema,
  reviewResponseSchema,
  type Review,
  type ReviewRequest,
  type BarbershopScheduleResponse,
  type MyAppointment,
  type RecentBarbershopsResponse,
} from '@shavey/contracts'
import { apiDelete, apiGet, apiPost } from '@/lib/http'

/**
 * R12, R19: agenda de quem entrou. Sem `past`, de hoje em diante; com `past`, os anteriores (do
 * mais recente ao mais antigo). `onlyClient` = "Meus agendamentos".
 */
export async function fetchMyAppointments(
  input: { onlyClient: boolean; past?: boolean },
  signal?: AbortSignal,
): Promise<MyAppointment[]> {
  const query = new URLSearchParams()
  if (input.onlyClient) query.set('como', 'cliente')
  if (input.past) query.set('quando', 'anteriores')
  const search = query.toString()
  const path = search ? `/me/appointments?${search}` : '/me/appointments'
  return (await apiGet(path, myAppointmentsResponseSchema, { signal })).appointments
}

/** R19: o cliente avalia o atendimento concluído (uma vez). */
export async function reviewAppointment(appointmentId: string, input: ReviewRequest): Promise<Review> {
  return (await apiPost(`/appointments/${encodeURIComponent(appointmentId)}/review`, input, reviewResponseSchema)).review
}

/** R4: barbearias onde já agendou, da mais recente para a mais antiga. */
export async function fetchRecentBarbershops(signal?: AbortSignal): Promise<RecentBarbershopsResponse['barbershops']> {
  return (await apiGet('/me/recent-barbershops', recentBarbershopsResponseSchema, { signal })).barbershops
}

/** R13, R14: iniciar, não compareceu e concluir (com pagamento no local). */
export function changeAttendance(
  appointmentId: string,
  action: 'start' | 'no-show' | 'complete',
  body: CompleteAppointmentRequest = {},
): Promise<AttendanceResponse> {
  return apiPost(`/appointments/${encodeURIComponent(appointmentId)}/${action}`, body, attendanceResponseSchema)
}

/** R15: agenda da barbearia num dia (só gerente). */
export function fetchBarbershopSchedule(
  barbershopId: string,
  date: string,
  signal?: AbortSignal,
): Promise<BarbershopScheduleResponse> {
  const path = `/barbershops/${encodeURIComponent(barbershopId)}/appointments?date=${encodeURIComponent(date)}`
  return apiGet(path, barbershopScheduleResponseSchema, { signal })
}

/** Spec 004, R4: quanto o cliente recupera se cancelar agora. */
export async function fetchCancellationPreview(appointmentId: string, signal?: AbortSignal): Promise<Cancellation> {
  const path = `/appointments/${encodeURIComponent(appointmentId)}/cancellation`
  return (await apiGet(path, cancellationPreviewResponseSchema, { signal })).cancellation
}

/** Spec 004, R1: cancela pelo cliente, pelo barbeiro do agendamento ou pelo gerente. */
export function cancelAppointment(appointmentId: string): Promise<CancelAppointmentResponse> {
  return apiPost(`/appointments/${encodeURIComponent(appointmentId)}/cancel`, {}, cancelAppointmentResponseSchema)
}

/** Spec 004, R13: fechamentos da agenda do próprio barbeiro (ainda não terminados). */
export async function fetchClosures(signal?: AbortSignal): Promise<Closure[]> {
  return (await apiGet('/me/schedule-closures', closureListResponseSchema, { signal })).closures
}

export function createClosure(input: CreateClosureRequest): Promise<CreateClosureResponse> {
  return apiPost('/me/schedule-closures', input, createClosureResponseSchema)
}

export function removeClosure(closureId: string): Promise<void> {
  return apiDelete(`/me/schedule-closures/${encodeURIComponent(closureId)}`)
}

/** Spec 004, R14: o cliente remarca; R15: o barbeiro propõe. */
export function changeSchedule(
  appointmentId: string,
  mode: 'reschedule' | 'reschedule-proposal',
  startsAt: string,
): Promise<RescheduleResponse> {
  return apiPost(`/appointments/${encodeURIComponent(appointmentId)}/${mode}`, { startsAt }, rescheduleResponseSchema)
}

/** Spec 004, R15: o cliente aceita ou recusa a proposta do barbeiro. */
export function answerProposal(appointmentId: string, accept: boolean): Promise<RescheduleResponse> {
  const path = `/appointments/${encodeURIComponent(appointmentId)}/reschedule-proposal/${accept ? 'accept' : 'decline'}`
  return apiPost(path, {}, rescheduleResponseSchema)
}
