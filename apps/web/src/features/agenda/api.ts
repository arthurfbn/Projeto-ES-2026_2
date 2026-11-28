import {
  barbershopScheduleResponseSchema,
  myAppointmentsResponseSchema,
  recentBarbershopsResponseSchema,
  type BarbershopScheduleResponse,
  type MyAppointment,
  type RecentBarbershopsResponse,
} from '@shavey/contracts'
import { apiGet } from '@/lib/http'

/** R12: agenda de quem entrou, de hoje em diante; `onlyClient` = "Meus agendamentos". */
export async function fetchMyAppointments(onlyClient: boolean, signal?: AbortSignal): Promise<MyAppointment[]> {
  const path = onlyClient ? '/me/appointments?como=cliente' : '/me/appointments'
  return (await apiGet(path, myAppointmentsResponseSchema, { signal })).appointments
}

/** R4: barbearias onde já agendou, da mais recente para a mais antiga. */
export async function fetchRecentBarbershops(signal?: AbortSignal): Promise<RecentBarbershopsResponse['barbershops']> {
  return (await apiGet('/me/recent-barbershops', recentBarbershopsResponseSchema, { signal })).barbershops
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
