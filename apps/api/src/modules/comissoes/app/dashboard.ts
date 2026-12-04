import { fail, ok, type Result } from '../../../shared/result'
import { saoPauloDate } from '../core/activation'
import { monthBounds, monthOf } from '../core/commission-entry'
import { barberDashboard, checkPeriod, type DashboardTotals } from '../core/dashboard'
import type { CommissionPorts } from './ports'

export type BarberDashboardView = {
  from: string
  to: string
  barbershopId: string | null
  totals: DashboardTotals
  topServices: Array<{
    service: { id: string; name: string }
    barbershop: { id: string; name: string }
    averageRating: number
    reviewCount: number
  }>
}

/** Último dia do mês (AAAA-MM-DD): o dia anterior ao início do mês seguinte. */
function lastDayOf(month: string): string {
  const next = new Date(`${monthBounds(month).toDay}T00:00:00Z`)
  return new Date(next.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/**
 * R20: painel do barbeiro, só com os dados dele (todos os vínculos, ou o da barbearia pedida). Sem
 * período, o mês atual em São Paulo.
 */
export async function barberDashboardOf(
  ports: CommissionPorts,
  input: { userId: string; from?: string; to?: string; barbershopId?: string },
): Promise<Result<BarberDashboardView, 'INVALID_PERIOD' | 'BARBERSHOP_NOT_FOUND'>> {
  const month = monthOf(saoPauloDate(ports.clock.now()))
  const from = input.from ?? `${month}-01`
  const to = input.to ?? lastDayOf(month)
  const period = checkPeriod({ from, to })
  if (!period.ok) return period

  const all = await ports.catalog.membershipsOfUser(input.userId)
  const memberships = input.barbershopId ? all.filter((m) => m.barbershopId === input.barbershopId) : all
  if (input.barbershopId && memberships.length === 0) return fail('BARBERSHOP_NOT_FOUND')

  const entries = await ports.commissions.dashboardEntries({
    membershipIds: memberships.map((membership) => membership.id),
    ...period.value,
  })
  const appointmentIds = entries.map((entry) => entry.appointmentId)
  const [tips, ratings] = await Promise.all([
    ports.tips.tipsByAppointment(appointmentIds),
    ports.ratings.ratingsFor(appointmentIds),
  ])
  const { totals, topServices } = barberDashboard({ entries, tips, ratings })

  // Nomes só dos serviços que aparecem no ranking, buscados por barbearia (ADR-0003).
  const shopName = new Map(all.map((membership) => [membership.barbershopId, membership.barbershopName]))
  const shops = [...new Set(topServices.map((top) => top.barbershopId))]
  const names = new Map(
    (
      await Promise.all(
        shops.map(async (barbershopId) => {
          const serviceIds = topServices.filter((top) => top.barbershopId === barbershopId).map((top) => top.serviceId)
          return [...(await ports.catalog.serviceNames({ barbershopId, serviceIds }))]
        }),
      )
    ).flat(),
  )

  return ok({
    from,
    to,
    barbershopId: input.barbershopId ?? null,
    totals,
    topServices: topServices.map((top) => ({
      service: { id: top.serviceId, name: names.get(top.serviceId) ?? '' },
      barbershop: { id: top.barbershopId, name: shopName.get(top.barbershopId) ?? '' },
      averageRating: top.averageRating,
      reviewCount: top.reviewCount,
    })),
  })
}
