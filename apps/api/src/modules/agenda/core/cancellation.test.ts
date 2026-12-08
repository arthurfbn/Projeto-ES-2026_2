import { describe, expect, it } from 'vitest'
import { planCancellation, refundablePercentage } from './cancellation'

const HOUR = 60 * 60_000
const startsAt = new Date('2026-12-05T10:00:00-03:00')
const before = (hours: number) => new Date(startsAt.getTime() - hours * HOUR)

/** Agendado com bastante antecedência (3 dias antes). */
const bookedEarly = before(72)

describe('refundablePercentage (R2) — cliente, agendado com ≥ 24h de antecedência', () => {
  it.each([
    [48, 100],
    [24, 100], // "≥ 24h" inclusivo
    [23.99, 75],
    [12.01, 75],
    [12, 50], // faixas fechadas no limite superior: 12h é da faixa 12h–6h
    [11.99, 50],
    [6.01, 50],
    [6, 25], // 6h é da faixa 6h–1h
    [5.99, 25],
    [1.01, 25],
    [1, 0], // "≤ 1h" inclusivo
    [0.5, 0],
    [0, 0],
  ])('cancelando %sh antes recupera %s%%', (hours, expected) => {
    expect(refundablePercentage({ startsAt, bookedAt: bookedEarly, cancelledAt: before(hours), cancelledBy: 'client' })).toBe(
      expected,
    )
  })

  it('CA1: agendado há 3 dias para amanhã às 10:00; cancela às 20:00 de hoje (14h) → 75%; às 09:30 → 0%', () => {
    const cancel = (at: string) =>
      refundablePercentage({ startsAt, bookedAt: bookedEarly, cancelledAt: new Date(at), cancelledBy: 'client' })
    expect(cancel('2026-12-04T20:00:00-03:00')).toBe(75)
    expect(cancel('2026-12-05T09:30:00-03:00')).toBe(0)
  })
})

describe('refundablePercentage (R2) — cliente, agendado com < 24h de antecedência', () => {
  const todayAt18 = new Date('2026-12-05T18:00:00-03:00')
  const bookedSameDay = new Date('2026-12-05T08:00:00-03:00')
  const cancel = (at: string) =>
    refundablePercentage({ startsAt: todayAt18, bookedAt: bookedSameDay, cancelledAt: new Date(at), cancelledBy: 'client' })

  it('CA2: agendado às 08:00 para 18:00; cancela às 16:00 → 100%; às 17:30 → 0%', () => {
    expect(cancel('2026-12-05T16:00:00-03:00')).toBe(100)
    expect(cancel('2026-12-05T17:30:00-03:00')).toBe(0)
  })

  it('mais de 1h antes é 100%; exatamente 1h antes já é 0%', () => {
    expect(cancel('2026-12-05T16:59:00-03:00')).toBe(100)
    expect(cancel('2026-12-05T17:00:00-03:00')).toBe(0)
  })

  it('agendado com 23h59 de antecedência ainda é "menos de 24h"', () => {
    const bookedAt = new Date(startsAt.getTime() - 24 * HOUR + 60_000)
    expect(refundablePercentage({ startsAt, bookedAt, cancelledAt: before(10), cancelledBy: 'client' })).toBe(100)
  })
})

describe('refundablePercentage (R2) — quem não é o cliente', () => {
  it.each(['barber', 'manager', 'system'] as const)('CA3: cancelado por %s é sempre 100%%', (cancelledBy) => {
    expect(refundablePercentage({ startsAt, bookedAt: before(2), cancelledAt: before(0.1), cancelledBy })).toBe(100)
  })
})

describe('planCancellation (R1)', () => {
  const base = { startsAt, bookedAt: bookedEarly, now: before(14), cancelledBy: 'client' as const, priceCents: 5000 }

  it('cancela pendente ou confirmado, com o percentual e os valores', () => {
    expect(planCancellation({ ...base, status: 'confirmed' })).toEqual({
      ok: true,
      value: { refundablePercentage: 75, refundableCents: 3750, retainedCents: 1250 },
    })
    expect(planCancellation({ ...base, status: 'pending' }).ok).toBe(true)
  })

  it('pendente (online ainda não pago) nunca foi confirmado: recupera 100%, sem cobrança, até em cima da hora', () => {
    expect(planCancellation({ ...base, status: 'pending', now: before(0.5) })).toEqual({
      ok: true,
      value: { refundablePercentage: 100, refundableCents: 5000, retainedCents: 0 },
    })
  })

  it.each(['client', 'barber', 'manager'] as const)('depois de chegado o horário, %s não cancela mais', (cancelledBy) => {
    for (const hours of [0, -2]) {
      expect(planCancellation({ ...base, cancelledBy, status: 'confirmed', now: before(hours) })).toEqual({
        ok: false,
        error: 'ALREADY_STARTED',
      })
    }
  })

  it.each(['in_progress', 'completed', 'cancelled', 'no_show'] as const)('não cancela %s', (status) => {
    expect(planCancellation({ ...base, status })).toEqual({ ok: false, error: 'INVALID_STATUS' })
  })

  it('arredonda a parte recuperável para baixo em centavos (o resto fica retido)', () => {
    const plan = planCancellation({ ...base, status: 'confirmed', priceCents: 4999 })
    expect(plan.ok && plan.value).toEqual({ refundablePercentage: 75, refundableCents: 3749, retainedCents: 1250 })
  })
})
