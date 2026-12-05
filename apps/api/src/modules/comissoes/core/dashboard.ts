import { fail, ok, type Result } from '../../../shared/result'
import { FULL_PERCENTAGE_BP } from './tiered-commission'

/**
 * Painel do barbeiro (spec 004, R20; CONTEXT "Faturamento", "Margem", "Ticket médio"). Cada
 * atendimento concluído e pago tem um lançamento de comissão (R19 da spec 003), com a base = preço
 * congelado; o painel soma os lançamentos do período. Gorjeta e avaliação chegam por atendimento.
 */

export type DashboardEntry = {
  appointmentId: string
  barbershopId: string
  serviceId: string
  baseCents: number
  commissionCents: number
}

export type DashboardTotals = {
  /** Faturamento gerado: soma dos preços pagos (sem gorjeta). */
  revenueCents: number
  commissionCents: number
  tipCents: number
  completedCount: number
  /** Comissão ÷ faturamento, em pontos-base; null sem faturamento. */
  marginBp: number | null
  /** Faturamento ÷ atendimentos; null sem atendimento. */
  averageTicketCents: number | null
  /** Média das notas, com uma casa; null sem avaliação. */
  averageRating: number | null
  reviewCount: number
}

export type TopService = { barbershopId: string; serviceId: string; averageRating: number; reviewCount: number }

const TOP_SERVICES = 3

/** Divisão inteira arredondada (meio para cima), só para valores ≥ 0. */
const roundedDivision = (numerator: number, denominator: number) => Math.floor((2 * numerator + denominator) / (2 * denominator))
const oneDecimal = (value: number) => Math.round(value * 10) / 10

export function barberDashboard(input: {
  entries: readonly DashboardEntry[]
  tips: ReadonlyMap<string, number>
  ratings: ReadonlyMap<string, number>
}): { totals: DashboardTotals; topServices: TopService[] } {
  const { entries, tips, ratings } = input
  const sum = (pick: (entry: DashboardEntry) => number) => entries.reduce((total, entry) => total + pick(entry), 0)

  const revenueCents = sum((entry) => entry.baseCents)
  const commissionCents = sum((entry) => entry.commissionCents)
  const rated = entries.flatMap((entry) => {
    const rating = ratings.get(entry.appointmentId)
    return rating === undefined ? [] : [{ entry, rating }]
  })
  const ratingSum = rated.reduce((total, { rating }) => total + rating, 0)

  const byService = new Map<string, { barbershopId: string; serviceId: string; sum: number; count: number }>()
  for (const { entry, rating } of rated) {
    const key = `${entry.barbershopId}|${entry.serviceId}`
    const current = byService.get(key) ?? { barbershopId: entry.barbershopId, serviceId: entry.serviceId, sum: 0, count: 0 }
    byService.set(key, { ...current, sum: current.sum + rating, count: current.count + 1 })
  }
  const topServices = [...byService.values()]
    .map(({ barbershopId, serviceId, sum: total, count }) => ({
      barbershopId,
      serviceId,
      averageRating: oneDecimal(total / count),
      reviewCount: count,
    }))
    .sort((a, b) => b.averageRating - a.averageRating || b.reviewCount - a.reviewCount)
    .slice(0, TOP_SERVICES)

  return {
    totals: {
      revenueCents,
      commissionCents,
      tipCents: sum((entry) => tips.get(entry.appointmentId) ?? 0),
      completedCount: entries.length,
      marginBp: revenueCents > 0 ? roundedDivision(commissionCents * FULL_PERCENTAGE_BP, revenueCents) : null,
      averageTicketCents: entries.length > 0 ? roundedDivision(revenueCents, entries.length) : null,
      averageRating: rated.length > 0 ? oneDecimal(ratingSum / rated.length) : null,
      reviewCount: rated.length,
    },
    topServices,
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Período do painel em datas de São Paulo, fim inclusivo → intervalo [fromDay, toDay). */
export function checkPeriod(input: { from: string; to: string }): Result<{ fromDay: string; toDay: string }, 'INVALID_PERIOD'> {
  if (input.to < input.from) return fail('INVALID_PERIOD')
  const next = new Date(new Date(`${input.to}T00:00:00Z`).getTime() + DAY_MS).toISOString().slice(0, 10)
  return ok({ fromDay: input.from, toDay: next })
}
