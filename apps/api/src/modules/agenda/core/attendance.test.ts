import { describe, expect, it } from 'vitest'
import { planCompletion, planNoShow, planStart } from './attendance'

const at = (time: string) => new Date(`2026-11-30T${time}:00-03:00`)
const confirmedAt10 = { status: 'confirmed' as const, startsAt: at('10:00') }

describe('planStart (R13)', () => {
  it('CA10: às 09:40 é cedo demais; às 09:45 entra em atendimento', () => {
    expect(planStart({ ...confirmedAt10, now: at('09:40') })).toEqual({ ok: false, error: 'TOO_EARLY_TO_START' })
    expect(planStart({ ...confirmedAt10, now: at('09:45') })).toEqual({ ok: true, value: 'in_progress' })
  })

  it.each(['pending', 'in_progress', 'completed', 'cancelled', 'no_show'] as const)(
    'só inicia confirmado (não %s)',
    (status) => {
      expect(planStart({ status, startsAt: at('10:00'), now: at('10:00') })).toEqual({
        ok: false,
        error: 'INVALID_STATUS',
      })
    },
  )
})

describe('planNoShow (R13)', () => {
  it('CA10: antes das 10:00 dá erro; a partir do horário vira não compareceu', () => {
    expect(planNoShow({ ...confirmedAt10, now: at('09:59') })).toEqual({ ok: false, error: 'TOO_EARLY_FOR_NO_SHOW' })
    expect(planNoShow({ ...confirmedAt10, now: at('10:00') })).toEqual({ ok: true, value: 'no_show' })
  })

  it('só marca a partir de confirmado', () => {
    expect(planNoShow({ status: 'in_progress', startsAt: at('10:00'), now: at('10:30') })).toEqual({
      ok: false,
      error: 'INVALID_STATUS',
    })
  })
})

describe('planCompletion (R13, R14)', () => {
  const inProgressOnSite = { status: 'in_progress' as const, paymentMethod: 'on_site' as const, priceCents: 5000 }

  it('CA11: no local, sem informar a forma, dá erro', () => {
    expect(planCompletion({ ...inProgressOnSite, onSite: {} })).toEqual({ ok: false, error: 'PAYMENT_METHOD_REQUIRED' })
  })

  it('CA11: com Pix e gorjeta de R$ 5, conclui com pagamento de preço congelado + gorjeta', () => {
    expect(planCompletion({ ...inProgressOnSite, onSite: { method: 'pix', tipCents: 500 } })).toEqual({
      ok: true,
      value: { status: 'completed', payment: { method: 'pix', amountCents: 5000, tipCents: 500 } },
    })
  })

  it('gorjeta é opcional; sem ela, zero', () => {
    const plan = planCompletion({ ...inProgressOnSite, onSite: { method: 'cash' } })
    expect(plan.ok && plan.value.payment).toEqual({ method: 'cash', amountCents: 5000, tipCents: 0 })
  })

  it('gorjeta negativa ou fracionada dá erro', () => {
    expect(planCompletion({ ...inProgressOnSite, onSite: { method: 'card', tipCents: -1 } })).toEqual({
      ok: false,
      error: 'INVALID_TIP',
    })
    expect(planCompletion({ ...inProgressOnSite, onSite: { method: 'card', tipCents: 2.5 } })).toEqual({
      ok: false,
      error: 'INVALID_TIP',
    })
  })

  it('pago online conclui sem registrar pagamento no local', () => {
    expect(planCompletion({ status: 'in_progress', paymentMethod: 'online', priceCents: 5000, onSite: {} })).toEqual({
      ok: true,
      value: { status: 'completed', payment: null },
    })
  })

  it('só conclui em atendimento', () => {
    expect(planCompletion({ ...inProgressOnSite, status: 'confirmed', onSite: { method: 'pix' } })).toEqual({
      ok: false,
      error: 'INVALID_STATUS',
    })
  })
})
