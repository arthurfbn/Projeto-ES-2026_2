import { fail, ok, type Result } from '../../../shared/result'
import { planAppointment, type PaymentMethod } from '../core/booking'
import { applyClientBlocks } from '../core/blocks'
import { checkClientDebt } from '../core/debt'
import { excludeSelf } from '../core/self-booking'
import { saoPauloDate } from '../core/slots'
import type { AgendaPorts, AppointmentRecord } from './ports'
import { loadBookingContext } from './slots'

export type BookedAppointment = AppointmentRecord & { barberName: string; checkoutUrl: string | null }

type BookingError =
  | 'SERVICE_NOT_FOUND'
  | 'SLOT_NOT_AVAILABLE'
  | 'PAYMENT_UNAVAILABLE'
  | 'INVALID_TIP'
  | 'CLIENT_HAS_OPEN_CHARGES'
  | 'CLIENT_BLOCKED'
  | 'CANNOT_BOOK_SELF'

/**
 * R9–R11: o cliente agenda um horário livre, com um barbeiro ou com "qualquer barbeiro". O core
 * confere que o horário ainda é livre; a constraint do banco resolve a corrida entre dois clientes.
 * R10, R16: online nasce pendente, segura o horário e abre o pagamento (preço + gorjeta); se o
 * pagamento não abre, o agendamento é cancelado na hora e o horário volta a ficar livre.
 */
export async function bookAppointment(
  ports: AgendaPorts,
  input: {
    clientUserId: string
    barbershopId: string
    serviceId: string
    membershipId?: string
    startsAt: Date
    paymentMethod: PaymentMethod
    tipCents?: number
    /** Endereço da web de onde o cliente agendou, para voltar do pagamento. */
    webBaseUrl: string
  },
): Promise<Result<BookedAppointment, BookingError>> {
  // Spec 004, R8: quem tem cobrança em aberto não agenda em nenhuma barbearia.
  const debt = checkClientDebt(await ports.debts.openChargesCentsOf(input.clientUserId))
  if (!debt.ok) return debt

  const context = await loadBookingContext(ports, { ...input, date: saoPauloDate(input.startsAt) })
  if (!context) return fail('SERVICE_NOT_FOUND')

  // Spec 003, R7a: o barbeiro não agenda consigo mesmo.
  const others = excludeSelf({
    barbers: context.barbers,
    clientUserId: input.clientUserId,
    requestedMembershipId: input.membershipId,
  })
  if (!others.ok) return others

  // Spec 004, R10: bloqueado pela barbearia não agenda nela; pelo barbeiro, não agenda com ele.
  const allowed = applyClientBlocks({
    barbers: others.value,
    requestedMembershipId: input.membershipId,
    blocks: await ports.debts.blocksFor({ clientUserId: input.clientUserId, barbershopId: input.barbershopId }),
  })
  if (!allowed.ok) return allowed

  const plan = planAppointment({ ...context, barbers: allowed.value, ...input, now: ports.clock.now() })
  if (!plan.ok) return plan
  const barber = context.barbers.find((candidate) => candidate.membershipId === plan.value.membershipId)
  if (!barber) return fail('SLOT_NOT_AVAILABLE')

  const created = await ports.appointments.create({
    ...plan.value,
    barbershopId: input.barbershopId,
    clientUserId: input.clientUserId,
    barberUserId: barber.userId,
    serviceId: input.serviceId,
    bookedAt: ports.clock.now(),
  })
  if (!created.ok) return created
  const appointment = created.value
  if (input.paymentMethod !== 'online') return ok({ ...appointment, barberName: barber.name, checkoutUrl: null })

  const checkout = await ports.checkout.start({
    barbershopId: input.barbershopId,
    appointmentId: appointment.id,
    priceCents: appointment.priceCents,
    tipCents: input.tipCents ?? 0,
    description: `Agendamento com ${barber.name}`,
    successUrl: `${input.webBaseUrl}/pagamento/concluido?agendamento=${appointment.id}`,
    cancelUrl: `${input.webBaseUrl}/barbearias/${input.barbershopId}/pagina`,
  })
  if (!checkout.ok) {
    // O pagamento online não abriu: cancelado pelo sistema, com 100% (spec 004, R2), e o horário volta a ficar livre.
    await ports.appointments.cancel({
      appointmentId: appointment.id,
      from: 'pending',
      cancelledAt: ports.clock.now(),
      cancelledBy: 'system',
      cancelledByUserId: null,
      refundablePercentage: 100,
    })
    return checkout
  }
  return ok({ ...appointment, barberName: barber.name, checkoutUrl: checkout.value.checkoutUrl })
}
