import { describe, expect, it } from 'vitest'
import { checkoutAmounts, planPaymentOutcome } from './payment-outcome'

describe('planPaymentOutcome (ADR-0013; webhook é a fonte da verdade)', () => {
  it('CA12: pagamento confirmado num pendente → pago e agendamento confirmado', () => {
    expect(planPaymentOutcome({ paymentStatus: 'pending', event: 'succeeded' })).toEqual({
      payment: 'paid',
      appointment: 'confirm',
    })
  })

  it('CA12: sessão expirada num pendente → expirado e agendamento cancelado por expiração', () => {
    expect(planPaymentOutcome({ paymentStatus: 'pending', event: 'expired' })).toEqual({
      payment: 'expired',
      appointment: 'cancel',
    })
  })

  it('já resolvido não muda (evento repetido ou fora de ordem)', () => {
    for (const paymentStatus of ['paid', 'expired', 'failed', 'refunded'] as const) {
      expect(planPaymentOutcome({ paymentStatus, event: 'succeeded' })).toEqual({ payment: null, appointment: null })
      expect(planPaymentOutcome({ paymentStatus, event: 'expired' })).toEqual({ payment: null, appointment: null })
    }
  })
})

describe('checkoutAmounts (R16; ADR-0023)', () => {
  it('cobra o preço congelado mais a gorjeta, guardados separados', () => {
    expect(checkoutAmounts({ priceCents: 5000, tipCents: 500 })).toEqual({
      ok: true,
      value: { amountCents: 5000, tipCents: 500, totalCents: 5500 },
    })
  })

  it('sem gorjeta, só o preço', () => {
    expect(checkoutAmounts({ priceCents: 5000, tipCents: 0 })).toEqual({
      ok: true,
      value: { amountCents: 5000, tipCents: 0, totalCents: 5000 },
    })
  })

  it('gorjeta negativa ou fracionada é recusada', () => {
    expect(checkoutAmounts({ priceCents: 5000, tipCents: -1 })).toEqual({ ok: false, error: 'INVALID_TIP' })
    expect(checkoutAmounts({ priceCents: 5000, tipCents: 2.5 })).toEqual({ ok: false, error: 'INVALID_TIP' })
  })
})
