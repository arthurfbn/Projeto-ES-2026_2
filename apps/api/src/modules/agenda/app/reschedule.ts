import { fail, ok, type Result } from '../../../shared/result'
import type { Period } from '../core/closure'
import { planClientReschedule, planProposal, planProposalAnswer } from '../core/reschedule'
import { freeSlots, saoPauloDate } from '../core/slots'
import { saoPauloWhen } from './cancellation'
import type { AgendaPorts, AppointmentRecord } from './ports'
import { withLabels } from './schedule'
import { loadBookingContext } from './slots'

type NotFound = 'APPOINTMENT_NOT_FOUND'
type Who = 'client' | 'barber'
type Rescheduled = Pick<AppointmentRecord, 'id' | 'startsAt' | 'endsAt' | 'proposal'>

/** O agendamento, se o usuário for o cliente (remarca e responde) ou o barbeiro (propõe) dele. */
async function own(ports: AgendaPorts, appointmentId: string, userId: string, who: Who) {
  const appointment = await ports.appointments.findById(appointmentId)
  if (!appointment) return null
  const owner = who === 'client' ? appointment.clientUserId : appointment.barberUserId
  return owner === userId ? appointment : null
}

/**
 * Horários livres do mesmo barbeiro e serviço no dia de `newStart`, sem contar o próprio
 * agendamento, com a duração congelada dele (R14, R15).
 */
async function freeStartsFor(ports: AgendaPorts, appointment: AppointmentRecord, newStart: Date): Promise<Date[]> {
  const date = saoPauloDate(newStart)
  const context = await loadBookingContext(ports, {
    barbershopId: appointment.barbershopId,
    serviceId: appointment.serviceId,
    membershipId: appointment.membershipId,
    date,
    ignoreAppointmentId: appointment.id,
  })
  const barber = context?.barbers[0]
  if (!context || !barber) return []
  return freeSlots({
    barber: { ...barber, durationMinutes: appointment.durationMinutes },
    serviceIsActive: context.serviceIsActive,
    date,
    now: ports.clock.now(),
  })
}

const moved = (appointment: AppointmentRecord, period: Period, proposal: Period | null): Rescheduled => ({
  id: appointment.id,
  ...period,
  proposal,
})

/**
 * R14, R16: o cliente remarca sozinho até 1h antes, para outro horário livre do mesmo barbeiro. A base
 * da antecedência da política continua a de antes: remarcar não melhora a faixa de um cancelamento.
 */
export async function rescheduleByClient(
  ports: AgendaPorts,
  input: { appointmentId: string; userId: string; startsAt: Date },
): Promise<
  Result<Rescheduled, NotFound | 'INVALID_STATUS' | 'TOO_LATE_TO_RESCHEDULE' | 'SAME_SLOT' | 'SLOT_NOT_AVAILABLE'>
> {
  const appointment = await own(ports, input.appointmentId, input.userId, 'client')
  if (!appointment) return fail('APPOINTMENT_NOT_FOUND')
  const now = ports.clock.now()
  const plan = planClientReschedule({
    ...appointment,
    now,
    newStart: input.startsAt,
    freeStarts: await freeStartsFor(ports, appointment, input.startsAt),
  })
  if (!plan.ok) return plan

  const saved = await ports.appointments.reschedule({ appointmentId: appointment.id, from: appointment, ...plan.value, rescheduledAt: null })
  return saved.ok ? ok(moved(appointment, plan.value, null)) : saved
}

/**
 * R15: o barbeiro do agendamento propõe outro horário; o original continua valendo até a resposta, e
 * o cliente recebe um aviso com o prazo para responder.
 */
export async function proposeReschedule(
  ports: AgendaPorts,
  input: { appointmentId: string; userId: string; startsAt: Date },
): Promise<
  Result<Rescheduled, NotFound | 'INVALID_STATUS' | 'ORIGINAL_TIME_PASSED' | 'SAME_SLOT' | 'SLOT_NOT_AVAILABLE'>
> {
  const appointment = await own(ports, input.appointmentId, input.userId, 'barber')
  if (!appointment) return fail('APPOINTMENT_NOT_FOUND')
  const now = ports.clock.now()
  const plan = planProposal({
    ...appointment,
    now,
    newStart: input.startsAt,
    freeStarts: await freeStartsFor(ports, appointment, input.startsAt),
  })
  if (!plan.ok) return plan

  const saved = await ports.appointments.propose({ appointmentId: appointment.id, from: appointment, ...plan.value, proposedAt: now })
  if (!saved.ok) return saved

  const [labeled] = await withLabels(ports, [appointment])
  const deadline = new Date(Math.min(appointment.startsAt.getTime(), plan.value.startsAt.getTime()))
  await ports.notices.publish([
    {
      userId: appointment.clientUserId,
      kind: 'reschedule_proposed',
      message:
        `${labeled?.barberName ?? 'O barbeiro'} propôs mudar ${labeled?.serviceName ?? 'o agendamento'} na ` +
        `${labeled?.barbershopName ?? 'barbearia'} de ${saoPauloWhen.format(appointment.startsAt)} para ` +
        `${saoPauloWhen.format(plan.value.startsAt)}. Responda na Agenda até ${saoPauloWhen.format(deadline)}.`,
      barbershopId: appointment.barbershopId,
      appointmentId: appointment.id,
    },
  ])
  return ok(moved(appointment, { startsAt: appointment.startsAt, endsAt: appointment.endsAt }, plan.value))
}

/**
 * R15, R16: o cliente aceita (passa para o horário proposto, que vira a nova base da antecedência) ou
 * recusa (fica no original).
 */
export async function answerProposal(
  ports: AgendaPorts,
  input: { appointmentId: string; userId: string; accept: boolean },
): Promise<Result<Rescheduled, NotFound | 'INVALID_STATUS' | 'NO_PENDING_PROPOSAL' | 'SLOT_NOT_AVAILABLE'>> {
  const appointment = await own(ports, input.appointmentId, input.userId, 'client')
  if (!appointment) return fail('APPOINTMENT_NOT_FOUND')
  const now = ports.clock.now()
  const plan = planProposalAnswer({ ...appointment, now, proposal: appointment.proposal, accept: input.accept })
  if (!plan.ok) return plan

  const { accepted, ...period } = plan.value
  if (!accepted) {
    await ports.appointments.clearProposal(appointment.id)
    return ok(moved(appointment, period, null))
  }
  const saved = await ports.appointments.reschedule({ appointmentId: appointment.id, from: appointment, ...period, rescheduledAt: now })
  return saved.ok ? ok(moved(appointment, period, null)) : saved
}
