import { fail, ok, type Result } from '../../../shared/result'
import { saoPauloDate } from '../core/activation'
import { monthBounds, monthOf } from '../core/commission-entry'
import {
  barberDashboard,
  checkPeriod,
  managerDashboard,
  type DashboardTotals,
  type ManagerTotals,
} from '../core/dashboard'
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

/** Período pedido, ou o mês atual em São Paulo; fim inclusivo. */
function resolvePeriod(ports: CommissionPorts, input: { from?: string; to?: string }) {
  const month = monthOf(saoPauloDate(ports.clock.now()))
  const from = input.from ?? `${month}-01`
  const to = input.to ?? lastDayOf(month)
  const checked = checkPeriod({ from, to })
  return checked.ok ? ok({ from, to, ...checked.value }) : checked
}

/**
 * R20: painel do barbeiro, só com os dados dele (todos os vínculos, ou o da barbearia pedida). Sem
 * período, o mês atual em São Paulo.
 */
export async function barberDashboardOf(
  ports: CommissionPorts,
  input: { userId: string; from?: string; to?: string; barbershopId?: string },
): Promise<Result<BarberDashboardView, 'INVALID_PERIOD' | 'BARBERSHOP_NOT_FOUND'>> {
  const period = resolvePeriod(ports, input)
  if (!period.ok) return period
  const { from, to } = period.value

  const all = await ports.catalog.membershipsOfUser(input.userId)
  const memberships = input.barbershopId ? all.filter((m) => m.barbershopId === input.barbershopId) : all
  if (input.barbershopId && memberships.length === 0) return fail('BARBERSHOP_NOT_FOUND')

  const entries = await ports.commissions.dashboardEntries({
    membershipIds: memberships.map((membership) => membership.id),
    fromDay: period.value.fromDay,
    toDay: period.value.toDay,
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

export type ManagerDashboardView = {
  from: string
  to: string
  barbershopId: string | null
  barbershops: Array<{ id: string; name: string }>
  totals: ManagerTotals
  barbers: Array<{
    membershipId: string
    name: string
    barbershop: { id: string; name: string }
    revenueCents: number
    commissionCents: number
    completedCount: number
  }>
}

/**
 * R21: painel do gerente: uma barbearia que ele gerencia, ou o geral (todas). Quem não gerencia
 * a barbearia pedida (ou nenhuma) recebe NOT_A_MANAGER.
 */
export async function managerDashboardOf(
  ports: CommissionPorts,
  input: { userId: string; from?: string; to?: string; barbershopId?: string },
): Promise<Result<ManagerDashboardView, 'INVALID_PERIOD' | 'NOT_A_MANAGER'>> {
  const period = resolvePeriod(ports, input)
  if (!period.ok) return period
  const { from, to, fromDay, toDay } = period.value

  const managed = await ports.catalog.managedBarbershops(input.userId)
  const shops = input.barbershopId ? managed.filter((shop) => shop.id === input.barbershopId) : managed
  if (shops.length === 0) return fail('NOT_A_MANAGER')

  const barbershopIds = shops.map((shop) => shop.id)
  const [entries, memberships, attendance] = await Promise.all([
    ports.commissions.barbershopEntries({ barbershopIds, fromDay, toDay }),
    ports.catalog.membershipsOfBarbershops(barbershopIds),
    ports.attendance.countsFor({ barbershopIds, fromDay, toDay }),
  ])
  const { totals, barbers } = managerDashboard({ entries, memberships, attendance })

  const names = await ports.users.findNamesByIds([...new Set(memberships.map((membership) => membership.userId))])
  const userOf = new Map(memberships.map((membership) => [membership.id, membership.userId]))
  const shopName = new Map(managed.map((shop) => [shop.id, shop.name]))

  return ok({
    from,
    to,
    barbershopId: input.barbershopId ?? null,
    barbershops: managed,
    totals,
    barbers: barbers.map((barber) => ({
      membershipId: barber.membershipId,
      name: names.get(userOf.get(barber.membershipId) ?? '') ?? '',
      barbershop: { id: barber.barbershopId, name: shopName.get(barber.barbershopId) ?? '' },
      revenueCents: barber.revenueCents,
      commissionCents: barber.commissionCents,
      completedCount: barber.completedCount,
    })),
  })
}
