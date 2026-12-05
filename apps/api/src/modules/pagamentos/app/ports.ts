import type { Clock } from '../../../shared/clock'
import type { Result } from '../../../shared/result'
import type { PaymentEventKind, PaymentStatus } from '../core/payment-outcome'

/** Provedor de pagamento (nome neutro no domínio e no banco; ADR-0017). */
export type PaymentProvider = 'stripe'

export type CheckoutRequest = {
  paymentId: string
  description: string
  amountCents: number
  tipCents: number
  successUrl: string
  cancelUrl: string
  expiresAt: Date
}

/** Porta do provedor: cria a sessão de pagamento hospedada (o cartão nunca passa pela API). */
export interface PaymentGateway {
  readonly provider: PaymentProvider
  createCheckout(request: CheckoutRequest): Promise<{ providerSessionId: string; checkoutUrl: string }>
  /** Spec 004, R6: devolve parte de um pagamento; a mesma chave de idempotência não devolve duas vezes. */
  refund(input: { providerPaymentId: string; amountCents: number; idempotencyKey: string }): Promise<void>
  /** Encerra uma sessão de pagamento ainda aberta (agendamento cancelado antes de pagar). */
  expireCheckout(providerSessionId: string): Promise<void>
}

/** Evento do webhook já validado (assinatura) e traduzido; `payment` null = evento que não nos interessa. */
export type ProviderEvent = {
  providerEventId: string
  type: string
  payment: { kind: PaymentEventKind; paymentId: string; providerPaymentId: string | null } | null
}

/** Porta que valida a assinatura do webhook com o corpo cru e traduz o evento do provedor. */
export interface PaymentEventParser {
  parse(input: { rawBody: Buffer; signature: string | undefined }): Result<ProviderEvent, 'INVALID_SIGNATURE'>
}

export interface PaymentRepository {
  createPending(input: {
    barbershopId: string
    appointmentId: string
    provider: PaymentProvider
    amountCents: number
    tipCents: number
  }): Promise<{ id: string }>
  attachSession(input: { paymentId: string; providerSessionId: string }): Promise<void>
  markFailed(paymentId: string): Promise<void>
  findById(paymentId: string): Promise<{ id: string; appointmentId: string; status: PaymentStatus } | null>
  /** Só a partir de pendente (evento repetido não muda nada). */
  markPaid(input: { paymentId: string; providerPaymentId: string | null; paidAt: Date }): Promise<void>
  markExpired(paymentId: string): Promise<void>
  /** Spec 004: o pagamento online do agendamento (o mais recente), se houver. */
  onlinePaymentOf(appointmentId: string): Promise<{
    id: string
    status: PaymentStatus
    tipCents: number
    providerPaymentId: string | null
    providerSessionId: string | null
  } | null>
  /** R6: pago → reembolsado, só se ainda pago (dois cancelamentos ao mesmo tempo: só um reembolsa). */
  claimRefund(input: { paymentId: string; refundedCents: number; refundedAt: Date }): Promise<boolean>
  /** Desfaz o `claimRefund` quando o provedor recusa o reembolso. */
  releaseRefund(paymentId: string): Promise<void>
  eventSeen(input: { provider: PaymentProvider; providerEventId: string }): Promise<boolean>
  /** Registra o evento processado; o par (provider, id) é único, e repetir não é erro. */
  recordEvent(input: { provider: PaymentProvider; providerEventId: string; type: string }): Promise<void>
}

/**
 * O que o pagamento faz no agendamento. Implementada pelo módulo agenda (`createAppointmentPaymentState`):
 * este módulo não lê a tabela de agendamentos (ADR-0003). Só age sobre agendamento ainda pendente.
 */
export interface AppointmentPaymentState {
  confirmPending(appointmentId: string): Promise<boolean>
  cancelPending(appointmentId: string): Promise<boolean>
}

export type OutstandingChargeReason = 'late_cancellation' | 'no_show'

export type OutstandingChargeRecord = {
  id: string
  barbershopId: string
  appointmentId: string
  amountCents: number
  reason: OutstandingChargeReason
  createdAt: Date
}

/** Cobranças em aberto (spec 004, R7). Uma por agendamento: abrir de novo não duplica. */
export interface OutstandingChargeRepository {
  open(input: {
    barbershopId: string
    appointmentId: string
    clientUserId: string
    amountCents: number
    reason: OutstandingChargeReason
  }): Promise<void>
  listOpenForClient(clientUserId: string): Promise<OutstandingChargeRecord[]>
}

/**
 * Do módulo agenda: o que a tela mostra de cada agendamento da cobrança (data, serviço, barbearia).
 * Este módulo não lê as tabelas da agenda nem da barbearia (ADR-0003).
 */
export interface AppointmentSummaries {
  summaries(appointmentIds: readonly string[]): Promise<
    Map<string, { startsAt: Date; serviceName: string; barbershopName: string }>
  >
}

export type PaymentPorts = {
  payments: PaymentRepository
  clock: Clock
}
