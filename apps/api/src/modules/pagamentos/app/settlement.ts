import type { Clock } from '../../../shared/clock'
import { planCancellationSettlement, planNoShowSettlement } from '../core/settlement'
import type {
  AppointmentSummaries,
  OutstandingChargeRecord,
  OutstandingChargeRepository,
  PaymentGateway,
  PaymentRepository,
} from './ports'

export type SettlementPorts = {
  payments: PaymentRepository
  charges: OutstandingChargeRepository
  /** null = provedor não configurado: não há pagamento online para reembolsar nem encerrar. */
  gateway: PaymentGateway | null
  clock: Clock
}

type AppointmentRef = { appointmentId: string; barbershopId: string; clientUserId: string }

/** Só os dados do agendamento que a cobrança guarda (a entrada traz também os valores). */
const refOf = ({ appointmentId, barbershopId, clientUserId }: AppointmentRef): AppointmentRef => ({
  appointmentId,
  barbershopId,
  clientUserId,
})

/**
 * Spec 004, R6, R7: acerta o dinheiro de um cancelamento (chamado pelo cancelamento, #62, pela
 * porta `CancellationSettlement` da agenda). Repetir para o mesmo agendamento não reembolsa nem
 * cobra de novo.
 */
export async function settleCancellation(
  ports: SettlementPorts,
  input: AppointmentRef & { refundableCents: number; retainedCents: number },
): Promise<void> {
  const payment = await ports.payments.onlinePaymentOf(input.appointmentId)
  const plan = planCancellationSettlement({
    payment,
    refundableCents: input.refundableCents,
    retainedCents: input.retainedCents,
  })

  if (plan.refund && payment) {
    const claimed = await ports.payments.claimRefund({
      paymentId: payment.id,
      refundedCents: plan.refund.amountCents,
      refundedAt: ports.clock.now(),
    })
    // Outro acerto do mesmo agendamento já reembolsou (ou está reembolsando).
    if (claimed) {
      try {
        if (!ports.gateway || !payment.providerPaymentId) throw new Error('Pagamento online sem provedor para reembolsar')
        await ports.gateway.refund({
          providerPaymentId: payment.providerPaymentId,
          amountCents: plan.refund.amountCents,
          idempotencyKey: `refund-${payment.id}`,
        })
      } catch (error) {
        await ports.payments.releaseRefund(payment.id)
        throw error
      }
    }
  }

  if (plan.cancelCheckout && payment) {
    // Encerra no provedor antes de marcar: se falhar, o pagamento continua pendente e o erro aparece.
    if (ports.gateway && payment.providerSessionId) await ports.gateway.expireCheckout(payment.providerSessionId)
    await ports.payments.markExpired(payment.id)
  }

  if (plan.chargeCents > 0) {
    await ports.charges.open({ ...refOf(input), amountCents: plan.chargeCents, reason: 'late_cancellation' })
  }
}

/** Spec 004, R7: não compareceu sem ter pago → cobrança em aberto do preço congelado. */
export async function settleNoShow(
  ports: SettlementPorts,
  input: AppointmentRef & { priceCents: number },
): Promise<void> {
  const payment = await ports.payments.onlinePaymentOf(input.appointmentId)
  const { chargeCents } = planNoShowSettlement({ payment, priceCents: input.priceCents })
  if (chargeCents > 0) await ports.charges.open({ ...refOf(input), amountCents: chargeCents, reason: 'no_show' })
}

export type OutstandingChargeView = OutstandingChargeRecord & {
  appointment: { startsAt: Date; serviceName: string; barbershopName: string } | null
}

/** R7: o cliente vê as próprias cobranças em aberto (valor, barbearia e agendamento). */
export async function myOutstandingCharges(
  ports: { charges: OutstandingChargeRepository; appointments: AppointmentSummaries },
  clientUserId: string,
): Promise<OutstandingChargeView[]> {
  const charges = await ports.charges.listOpenForClient(clientUserId)
  const summaries = await ports.appointments.summaries(charges.map((charge) => charge.appointmentId))
  return charges.map((charge) => ({ ...charge, appointment: summaries.get(charge.appointmentId) ?? null }))
}
