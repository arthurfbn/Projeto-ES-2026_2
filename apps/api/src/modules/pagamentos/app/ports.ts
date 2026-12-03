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

export type PaymentPorts = {
  payments: PaymentRepository
  clock: Clock
}
