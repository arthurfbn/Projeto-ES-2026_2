import { describe, expect, it } from 'vitest'
import { planCancellationSettlement, planNoShowSettlement, type SettlementPayment } from './settlement'

const paid = (overrides: Partial<SettlementPayment> = {}): SettlementPayment => ({
  id: 'p1',
  status: 'paid',
  tipCents: 500,
  ...overrides,
})

describe('planCancellationSettlement (spec 004, R6, R7)', () => {
  it('CA5: pago online R$ 50 + gorjeta R$ 5, 50% recuperável → reembolso de R$ 30 (R$ 25 + gorjeta integral)', () => {
    expect(
      planCancellationSettlement({ payment: paid(), refundableCents: 2500, retainedCents: 2500 }),
    ).toEqual({ refund: { paymentId: 'p1', amountCents: 3000 }, cancelCheckout: null, chargeCents: 0 })
  })

  it('pago online e nada recuperável: a gorjeta ainda volta inteira', () => {
    expect(planCancellationSettlement({ payment: paid(), refundableCents: 0, retainedCents: 5000 })).toEqual({
      refund: { paymentId: 'p1', amountCents: 500 },
      cancelCheckout: null,
      chargeCents: 0,
    })
  })

  it('pago online sem gorjeta e nada recuperável: nada a reembolsar', () => {
    expect(
      planCancellationSettlement({ payment: paid({ tipCents: 0 }), refundableCents: 0, retainedCents: 5000 }),
    ).toEqual({ refund: null, cancelCheckout: null, chargeCents: 0 })
  })

  it('CA6: não pago (no local), cancelado com 1h antes (0% recuperável) → cobrança em aberto de R$ 50', () => {
    expect(planCancellationSettlement({ payment: null, refundableCents: 0, retainedCents: 5000 })).toEqual({
      refund: null,
      cancelCheckout: null,
      chargeCents: 5000,
    })
  })

  it('CA6: 100% recuperável → nenhuma cobrança', () => {
    expect(planCancellationSettlement({ payment: null, refundableCents: 5000, retainedCents: 0 })).toEqual({
      refund: null,
      cancelCheckout: null,
      chargeCents: 0,
    })
  })

  it('online ainda não pago: encerra o pagamento aberto e cobra a parte retida, como qualquer não pago', () => {
    expect(
      planCancellationSettlement({ payment: paid({ status: 'pending' }), refundableCents: 0, retainedCents: 5000 }),
    ).toEqual({ refund: null, cancelCheckout: { paymentId: 'p1' }, chargeCents: 5000 })
  })

  it('pagamento que expirou ou falhou conta como não pago', () => {
    for (const status of ['expired', 'failed'] as const) {
      expect(
        planCancellationSettlement({ payment: paid({ status }), refundableCents: 2500, retainedCents: 2500 }),
      ).toEqual({ refund: null, cancelCheckout: null, chargeCents: 2500 })
    }
  })

  it('já reembolsado: o mesmo cancelamento repetido não reembolsa de novo', () => {
    expect(
      planCancellationSettlement({ payment: paid({ status: 'refunded' }), refundableCents: 2500, retainedCents: 2500 }),
    ).toEqual({ refund: null, cancelCheckout: null, chargeCents: 0 })
  })
})

describe('planNoShowSettlement (spec 004, R7)', () => {
  it('não compareceu sem pagamento → cobrança em aberto do preço congelado', () => {
    expect(planNoShowSettlement({ payment: null, priceCents: 5000 })).toEqual({ chargeCents: 5000 })
  })

  it('não compareceu, mas já pago online → nada muda', () => {
    expect(planNoShowSettlement({ payment: paid(), priceCents: 5000 })).toEqual({ chargeCents: 0 })
  })
})
