import type { Clock } from '../../../shared/clock'
import { fail, ok, type Result } from '../../../shared/result'
import { planChargeCheckout, planOnSiteChargeSettlement } from '../core/charges'
import { CHECKOUT_TTL_MS } from './checkout'
import type {
  AppointmentSummaries,
  AppointmentSummary,
  ChargeCatalog,
  OutstandingChargeRecord,
  OutstandingChargeRepository,
  PaymentGateway,
  PaymentRepository,
  UserNames,
} from './ports'

/**
 * Spec 004, R9 (online): o cliente quita a própria cobrança em aberto pelo mesmo Checkout do
 * pagamento online. O pagamento fica ligado à cobrança; o webhook a quita (idempotente).
 */
export async function startChargeCheckout(
  ports: { payments: PaymentRepository; charges: OutstandingChargeRepository; gateway: PaymentGateway | null; clock: Clock },
  input: { chargeId: string; userId: string; webBaseUrl: string },
): Promise<Result<{ checkoutUrl: string }, 'CHARGE_NOT_FOUND' | 'ALREADY_SETTLED' | 'PAYMENT_UNAVAILABLE'>> {
  const charge = await ports.charges.findById(input.chargeId)
  if (!charge) return fail('CHARGE_NOT_FOUND')
  const plan = planChargeCheckout({ charge, userId: input.userId })
  if (!plan.ok) return plan
  const { gateway } = ports
  if (!gateway) return fail('PAYMENT_UNAVAILABLE')

  const payment = await ports.payments.createPending({
    barbershopId: charge.barbershopId,
    appointmentId: charge.appointmentId,
    provider: gateway.provider,
    amountCents: charge.amountCents,
    tipCents: 0,
    outstandingChargeId: charge.id,
  })
  try {
    const session = await gateway.createCheckout({
      paymentId: payment.id,
      description: 'Cobrança em aberto',
      amountCents: charge.amountCents,
      tipCents: 0,
      successUrl: `${input.webBaseUrl}/?quitacao=processando`,
      cancelUrl: `${input.webBaseUrl}/`,
      expiresAt: new Date(ports.clock.now().getTime() + CHECKOUT_TTL_MS),
    })
    await ports.payments.attachSession({ paymentId: payment.id, providerSessionId: session.providerSessionId })
    return ok({ checkoutUrl: session.checkoutUrl })
  } catch {
    await ports.payments.markFailed(payment.id)
    return fail('PAYMENT_UNAVAILABLE')
  }
}

type ChargeListPorts = {
  charges: OutstandingChargeRepository
  appointments: AppointmentSummaries
  catalog: ChargeCatalog
  users: UserNames
}

export type BarbershopChargeView = OutstandingChargeRecord & {
  clientName: string
  appointment: AppointmentSummary | null
}

/**
 * R9: cobranças em aberto da barbearia, para registrar a quitação no local. O gerente vê todas; o
 * barbeiro, só as dos agendamentos dele (os demais não veem nenhuma).
 */
export async function barbershopCharges(
  ports: ChargeListPorts,
  input: { barbershopId: string; userId: string },
): Promise<BarbershopChargeView[]> {
  const [charges, isManager] = await Promise.all([
    ports.charges.listOpenForBarbershop(input.barbershopId),
    ports.catalog.isManager(input),
  ])
  const summaries = await ports.appointments.summaries(charges.map((charge) => charge.appointmentId))
  const visible = charges.filter(
    (charge) => isManager || summaries.get(charge.appointmentId)?.barberUserId === input.userId,
  )
  const names = await ports.users.findNamesByIds([...new Set(visible.map((charge) => charge.clientUserId))])
  return visible.map((charge) => ({
    ...charge,
    clientName: names.get(charge.clientUserId) ?? '',
    appointment: summaries.get(charge.appointmentId) ?? null,
  }))
}

/** R9 (no local): o barbeiro do agendamento ou um gerente registra a quitação e a forma de pagamento. */
export async function settleChargeOnSite(
  ports: ChargeListPorts & { clock: Clock },
  input: { barbershopId: string; chargeId: string; userId: string; method: 'cash' | 'card' | 'pix' },
): Promise<Result<{ id: string; status: 'settled' }, 'CHARGE_NOT_FOUND' | 'ALREADY_SETTLED'>> {
  const charge = await ports.charges.findById(input.chargeId)
  if (!charge || charge.barbershopId !== input.barbershopId) return fail('CHARGE_NOT_FOUND')

  const [isManager, summaries] = await Promise.all([
    ports.catalog.isManager({ barbershopId: input.barbershopId, userId: input.userId }),
    ports.appointments.summaries([charge.appointmentId]),
  ])
  const plan = planOnSiteChargeSettlement({
    charge,
    isManager,
    isAppointmentBarber: summaries.get(charge.appointmentId)?.barberUserId === input.userId,
  })
  if (!plan.ok) return plan

  const settled = await ports.charges.settleOnSite({
    charge,
    method: input.method,
    recordedByUserId: input.userId,
    settledAt: ports.clock.now(),
  })
  return settled ? ok({ id: charge.id, status: 'settled' }) : fail('ALREADY_SETTLED')
}
