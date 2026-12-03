import { fail, ok, type Result } from '../../../shared/result'

/**
 * Pagamento online (spec 003, R10, R16, R17; ADR-0007, ADR-0013, ADR-0023). O webhook do provedor é
 * a fonte da verdade: só ele confirma ou cancela o agendamento pago online.
 */

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'expired' | 'refunded'

/** Evento do provedor já traduzido para o domínio (sem nome de fornecedor; ADR-0017). */
export type PaymentEventKind = 'succeeded' | 'expired'

export type PaymentOutcome = {
  /** Novo status do pagamento; null = nada muda. */
  payment: Extract<PaymentStatus, 'paid' | 'expired'> | null
  /** O que fazer com o agendamento pendente; null = nada muda. */
  appointment: 'confirm' | 'cancel' | null
}

/**
 * ADR-0013: pago → pagamento pago e agendamento confirmado; sessão expirada → pagamento expirado e
 * agendamento cancelado por expiração (sem custo, o horário volta a ficar livre). Só a partir de
 * pendente: evento repetido ou fora de ordem não muda nada (idempotência de efeito).
 */
export function planPaymentOutcome(input: { paymentStatus: PaymentStatus; event: PaymentEventKind }): PaymentOutcome {
  if (input.paymentStatus !== 'pending') return { payment: null, appointment: null }
  if (input.event === 'succeeded') return { payment: 'paid', appointment: 'confirm' }
  return { payment: 'expired', appointment: 'cancel' }
}

/**
 * R16 (ADR-0023): o Checkout cobra o preço congelado mais a gorjeta opcional; o pagamento guarda os
 * dois separados, porque a gorjeta não entra na base de comissão.
 */
export function checkoutAmounts(input: {
  priceCents: number
  tipCents: number
}): Result<{ amountCents: number; tipCents: number; totalCents: number }, 'INVALID_TIP'> {
  if (!Number.isInteger(input.tipCents) || input.tipCents < 0) return fail('INVALID_TIP')
  return ok({ amountCents: input.priceCents, tipCents: input.tipCents, totalCents: input.priceCents + input.tipCents })
}
