import { fail, ok, type Result } from '../../../shared/result'
import { planCompletion, planNoShow, planStart, type OnSiteMethod } from '../core/attendance'
import type { AppointmentStatus } from '../core/booking'
import type { AgendaPorts, AppointmentRecord } from './ports'

type Actor = { appointmentId: string; userId: string }
type NotFound = 'APPOINTMENT_NOT_FOUND'

/**
 * R13: só o barbeiro do agendamento ou um gerente da barbearia age sobre ele. Para os outros
 * (cliente, outro barbeiro, gerente de outra barbearia), o agendamento "não existe".
 */
async function actionable(ports: AgendaPorts, { appointmentId, userId }: Actor): Promise<AppointmentRecord | null> {
  const appointment = await ports.appointments.findById(appointmentId)
  if (!appointment) return null
  if (appointment.barberUserId === userId) return appointment
  return (await ports.catalog.isManager({ barbershopId: appointment.barbershopId, userId })) ? appointment : null
}

async function moveTo(
  ports: AgendaPorts,
  appointment: AppointmentRecord,
  to: AppointmentStatus,
): Promise<Result<AppointmentStatus, 'INVALID_STATUS'>> {
  const moved = await ports.appointments.transition({ appointmentId: appointment.id, from: appointment.status, to })
  return moved ? ok(to) : fail('INVALID_STATUS')
}

/** R13: inicia o atendimento a partir de 15 minutos antes do horário. */
export async function startAppointment(
  ports: AgendaPorts,
  actor: Actor,
): Promise<Result<AppointmentStatus, NotFound | 'INVALID_STATUS' | 'TOO_EARLY_TO_START'>> {
  const appointment = await actionable(ports, actor)
  if (!appointment) return fail('APPOINTMENT_NOT_FOUND')
  const plan = planStart({ ...appointment, now: ports.clock.now() })
  if (!plan.ok) return plan
  return moveTo(ports, appointment, plan.value)
}

/** R13: o cliente não veio (a partir do horário marcado). Spec 004, R7: sem pagamento, nasce a cobrança. */
export async function markNoShow(
  ports: AgendaPorts,
  actor: Actor,
): Promise<Result<AppointmentStatus, NotFound | 'INVALID_STATUS' | 'TOO_EARLY_FOR_NO_SHOW'>> {
  const appointment = await actionable(ports, actor)
  if (!appointment) return fail('APPOINTMENT_NOT_FOUND')
  const plan = planNoShow({ ...appointment, now: ports.clock.now() })
  if (!plan.ok) return plan
  const moved = await moveTo(ports, appointment, plan.value)
  if (!moved.ok) return moved

  try {
    await ports.noShows.settle({
      appointmentId: appointment.id,
      barbershopId: appointment.barbershopId,
      clientUserId: appointment.clientUserId,
      priceCents: appointment.priceCents,
    })
  } catch (error) {
    // "Não compareceu" já está gravado; a cobrança que falhou vai para o relatório de erros.
    ports.errors.capture(error, { step: 'no_show_settlement', appointmentId: appointment.id })
  }
  return moved
}

/**
 * R13, R14, R19: conclui; pago no local, registra o pagamento (preço congelado + gorjeta). Concluído
 * é sempre pago (o online só é iniciado depois de confirmado pelo pagamento), então lança a comissão.
 */
export async function completeAppointment(
  ports: AgendaPorts,
  input: Actor & { method?: OnSiteMethod; tipCents?: number },
): Promise<
  Result<AppointmentStatus, NotFound | 'INVALID_STATUS' | 'PAYMENT_METHOD_REQUIRED' | 'INVALID_TIP'>
> {
  const appointment = await actionable(ports, input)
  if (!appointment) return fail('APPOINTMENT_NOT_FOUND')
  const plan = planCompletion({
    ...appointment,
    onSite: { ...(input.method ? { method: input.method } : {}), ...(input.tipCents !== undefined ? { tipCents: input.tipCents } : {}) },
  })
  if (!plan.ok) return plan

  const completed = await ports.appointments.complete({
    appointmentId: appointment.id,
    barbershopId: appointment.barbershopId,
    payment: plan.value.payment && { ...plan.value.payment, recordedByUserId: input.userId, paidAt: ports.clock.now() },
  })
  if (!completed) return fail('INVALID_STATUS')

  await ports.commissions.record({
    appointmentId: appointment.id,
    barbershopId: appointment.barbershopId,
    membershipId: appointment.membershipId,
    serviceId: appointment.serviceId,
    startsAt: appointment.startsAt,
    priceCents: appointment.priceCents,
  })
  return ok(plan.value.status)
}
