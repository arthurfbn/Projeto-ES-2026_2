import {
  barberDashboardResponseSchema,
  managerDashboardResponseSchema,
  type BarberDashboardQuery,
  type BarberDashboardResponse,
  type ManagerDashboardResponse,
} from '@shavey/contracts'
import { apiGet } from '@/lib/http'

const withQuery = (path: string, query: BarberDashboardQuery) => {
  const params = new URLSearchParams()
  if (query.from) params.set('from', query.from)
  if (query.to) params.set('to', query.to)
  if (query.barbershopId) params.set('barbershopId', query.barbershopId)
  const search = params.toString()
  return search ? `${path}?${search}` : path
}

/** R20: painel do barbeiro, só com os dados de quem entrou. */
export function fetchBarberDashboard(query: BarberDashboardQuery, signal?: AbortSignal): Promise<BarberDashboardResponse> {
  return apiGet(withQuery('/me/dashboard', query), barberDashboardResponseSchema, { signal })
}

/** R21: painel do gerente, de uma barbearia que ele gerencia ou o geral. */
export function fetchManagerDashboard(query: BarberDashboardQuery, signal?: AbortSignal): Promise<ManagerDashboardResponse> {
  return apiGet(withQuery('/me/manager-dashboard', query), managerDashboardResponseSchema, { signal })
}
