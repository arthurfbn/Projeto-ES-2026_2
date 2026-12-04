import { barberDashboardResponseSchema, type BarberDashboardQuery, type BarberDashboardResponse } from '@shavey/contracts'
import { apiGet } from '@/lib/http'

/** R20: painel do barbeiro, só com os dados de quem entrou. */
export function fetchBarberDashboard(query: BarberDashboardQuery, signal?: AbortSignal): Promise<BarberDashboardResponse> {
  const params = new URLSearchParams()
  if (query.from) params.set('from', query.from)
  if (query.to) params.set('to', query.to)
  if (query.barbershopId) params.set('barbershopId', query.barbershopId)
  const search = params.toString()
  return apiGet(search ? `/me/dashboard?${search}` : '/me/dashboard', barberDashboardResponseSchema, { signal })
}
