import type { PaymentStatus } from './payment-outcome'

/**
 * O dinheiro depois de um cancelamento ou de um não comparecimento (spec 004, R6, R7; ADR-0007,
 * ADR-0012). A política (quanto é recuperável) é do cancelamento (#62, `refundablePercentage`);
 * aqui se decide o que fazer com o pagamento online e se nasce uma cobrança em aberto.
 */

/** O pagamento online do agendamento, se houver (pago no local só é registrado ao concluir). */
export type SettlementPayment = { id: string; status: PaymentStatus; tipCents: number }

export type CancellationSettlementPlan = {
  /** R6: reembolso da parte recuperável do preço + a gorjeta inteira. */
  refund: { paymentId: string; amountCents: number } | null
  /** Pagamento online ainda aberto: encerra, para o cliente não pagar um agendamento cancelado. */
  cancelCheckout: { paymentId: string } | null
  /** R7: cobrança em aberto da parte retida do preço (0 = não nasce cobrança). */
  chargeCents: number
}

export function planCancellationSettlement(input: {
  payment: SettlementPayment | null
  refundableCents: number
  retainedCents: number
}): CancellationSettlementPlan {
  const { payment } = input
  if (payment?.status === 'paid') {
    const amountCents = input.refundableCents + payment.tipCents
    return { refund: amountCents > 0 ? { paymentId: payment.id, amountCents } : null, cancelCheckout: null, chargeCents: 0 }
  }
  // Já reembolsado: o cancelamento já foi acertado (o mesmo evento repetido não faz nada).
  if (payment?.status === 'refunded') return { refund: null, cancelCheckout: null, chargeCents: 0 }

  return {
    refund: null,
    cancelCheckout: payment?.status === 'pending' ? { paymentId: payment.id } : null,
    chargeCents: input.retainedCents,
  }
}

/** R7: não compareceu sem ter pago → cobrança em aberto do preço congelado (nada é recuperável). */
export function planNoShowSettlement(input: { payment: SettlementPayment | null; priceCents: number }): {
  chargeCents: number
} {
  return { chargeCents: input.payment?.status === 'paid' ? 0 : input.priceCents }
}
