import { planPaymentOutcome } from '../core/payment-outcome'
import type { AppointmentPaymentState, PaymentPorts, PaymentProvider, ProviderEvent } from './ports'

export type WebhookResult = 'applied' | 'duplicate' | 'ignored' | 'unknown_payment'

/**
 * R17 (ADR-0007, ADR-0013): aplica um evento do provedor. Idempotente por (provider, id do evento):
 * evento já registrado não faz nada. As mudanças só valem a partir de pendente (pagamento e
 * agendamento), então reaplicar depois de uma falha no meio do caminho também não duplica efeito;
 * o evento é registrado por último.
 */
export async function handlePaymentEvent(
  ports: PaymentPorts & { appointments: AppointmentPaymentState },
  input: { provider: PaymentProvider; event: ProviderEvent },
): Promise<WebhookResult> {
  const { provider, event } = input
  const key = { provider, providerEventId: event.providerEventId }
  if (await ports.payments.eventSeen(key)) return 'duplicate'

  const result = await apply(ports, event)
  await ports.payments.recordEvent({ ...key, type: event.type })
  return result
}

async function apply(
  ports: PaymentPorts & { appointments: AppointmentPaymentState },
  event: ProviderEvent,
): Promise<WebhookResult> {
  if (!event.payment) return 'ignored'
  const payment = await ports.payments.findById(event.payment.paymentId)
  if (!payment) return 'unknown_payment'

  const outcome = planPaymentOutcome({ paymentStatus: payment.status, event: event.payment.kind })
  if (outcome.payment === 'paid') {
    await ports.payments.markPaid({
      paymentId: payment.id,
      providerPaymentId: event.payment.providerPaymentId,
      paidAt: ports.clock.now(),
    })
  }
  // Spec 004, R9: o pagamento quita uma cobrança em aberto; o agendamento dela já foi cancelado ou
  // marcado como não compareceu, e não muda.
  if (payment.outstandingChargeId) {
    if (outcome.payment === 'paid') await ports.charges.settle({ chargeId: payment.outstandingChargeId, settledAt: ports.clock.now() })
    if (outcome.payment === 'expired') await ports.payments.markExpired(payment.id)
    return 'applied'
  }
  if (outcome.payment === 'expired') await ports.payments.markExpired(payment.id)
  if (outcome.appointment === 'confirm') await ports.appointments.confirmPending(payment.appointmentId)
  if (outcome.appointment === 'cancel') await ports.appointments.cancelPending(payment.appointmentId)
  return 'applied'
}
