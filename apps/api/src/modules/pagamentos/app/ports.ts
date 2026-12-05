import type { Clock } from '../../../shared/clock'
import type { Result } from '../../../shared/result'
import type { BlockScope } from '../core/blocks'
import type { DisputeStatus } from '../core/disputes'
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
    /** Spec 004, R9: o pagamento quita esta cobrança em aberto (e não o agendamento). */
    outstandingChargeId?: string
  }): Promise<{ id: string }>
  attachSession(input: { paymentId: string; providerSessionId: string }): Promise<void>
  markFailed(paymentId: string): Promise<void>
  findById(paymentId: string): Promise<{
    id: string
    appointmentId: string
    status: PaymentStatus
    outstandingChargeId: string | null
  } | null>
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
  clientUserId: string
  amountCents: number
  reason: OutstandingChargeReason
  status: 'open' | 'settled'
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
  /** R8: soma das cobranças abertas do cliente (0 = nada). */
  openTotalForClient(clientUserId: string): Promise<number>
  findById(chargeId: string): Promise<OutstandingChargeRecord | null>
  listOpenForBarbershop(barbershopId: string): Promise<OutstandingChargeRecord[]>
  /** R9, online: aberta → quitada (o webhook repetido não muda nada). */
  settle(input: { chargeId: string; settledAt: Date }): Promise<boolean>
  /**
   * R9, no local: aberta → quitada e o pagamento manual registrado, numa transação. Devolve false sem
   * gravar nada se a cobrança já tiver sido quitada no meio do caminho.
   */
  settleOnSite(input: {
    charge: OutstandingChargeRecord
    method: 'cash' | 'card' | 'pix'
    recordedByUserId: string
    settledAt: Date
  }): Promise<boolean>
}

/**
 * Do módulo agenda: o que a tela mostra de cada agendamento da cobrança (data, serviço, barbearia).
 * Este módulo não lê as tabelas da agenda nem da barbearia (ADR-0003).
 */
export type AppointmentSummary = { startsAt: Date; serviceName: string; barbershopName: string; barberUserId: string }

export interface AppointmentSummaries {
  summaries(appointmentIds: readonly string[]): Promise<Map<string, AppointmentSummary>>
}

export type ClientBlockRecord = {
  id: string
  barbershopId: string
  scope: BlockScope
  barberUserId: string | null
  clientUserId: string
  createdAt: Date
  /** R11: quando a cobrança que motivou o bloqueio foi quitada. */
  chargeSettledAt: Date | null
}

/** Bloqueios de cliente (spec 004, R10, R11). */
export interface ClientBlockRepository {
  create(input: {
    barbershopId: string
    scope: BlockScope
    barberUserId: string | null
    clientUserId: string
    chargeId: string
    createdByUserId: string
  }): Promise<Result<ClientBlockRecord, 'ALREADY_BLOCKED'>>
  findById(blockId: string): Promise<ClientBlockRecord | null>
  listForBarbershop(barbershopId: string): Promise<ClientBlockRecord[]>
  remove(blockId: string): Promise<void>
  /** R10: os bloqueios do cliente na barbearia, para o agendamento. */
  blocksFor(input: { clientUserId: string; barbershopId: string }): Promise<{ barbershop: boolean; barberUserIds: string[] }>
}

export type DisputeRecord = {
  id: string
  barbershopId: string
  chargeId: string
  clientUserId: string
  note: string | null
  status: DisputeStatus
  createdAt: Date
}

/** Contestações (spec 004, R12). */
export interface DisputeRepository {
  open(input: {
    barbershopId: string
    chargeId: string
    clientUserId: string
    note: string | null
  }): Promise<Result<DisputeRecord, 'DISPUTE_ALREADY_OPEN'>>
  findById(disputeId: string): Promise<DisputeRecord | null>
  listOpenForBarbershop(barbershopId: string): Promise<DisputeRecord[]>
  /** A contestação mais recente de cada cobrança pedida. */
  latestForCharges(chargeIds: readonly string[]): Promise<Map<string, { id: string; status: DisputeStatus }>>
  /**
   * R12, aceita: contestação aceita, cobrança quitada e pagamento no local registrado, numa
   * transação. false = decidida no meio do caminho ou cobrança já quitada (nada é gravado).
   */
  accept(input: {
    dispute: DisputeRecord
    charge: OutstandingChargeRecord
    method: 'cash' | 'card' | 'pix'
    decidedByUserId: string
    decidedAt: Date
  }): Promise<boolean>
  reject(input: { disputeId: string; decidedByUserId: string; decidedAt: Date }): Promise<boolean>
}

/** Do módulo barbearias: o usuário é gerente da barbearia (quitação no local, R9). */
export interface ChargeCatalog {
  isManager(input: { barbershopId: string; userId: string }): Promise<boolean>
}

/** Do módulo identidade: nome dos clientes, na lista de cobranças da barbearia. */
export interface UserNames {
  findNamesByIds(ids: readonly string[]): Promise<Map<string, string>>
}

export type PaymentPorts = {
  payments: PaymentRepository
  /** Spec 004, R9: o webhook quita a cobrança paga online. */
  charges: OutstandingChargeRepository
  clock: Clock
}
