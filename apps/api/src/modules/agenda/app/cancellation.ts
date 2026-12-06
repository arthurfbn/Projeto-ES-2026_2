import { fail, ok, type Result } from '../../../shared/result'
import { planCancellation, type CancellationActor, type CancellationPlan } from '../core/cancellation'
import type { AgendaPorts, AppointmentRecord } from './ports'
import { withLabels } from './schedule'

type Actor = { appointmentId: string; userId: string }
type NotFound = 'APPOINTMENT_NOT_FOUND'

export type CancellationPreview = CancellationPlan & { cancelledBy: CancellationActor; paymentMethod: AppointmentRecord['paymentMethod'] }

/**
 * Spec 004, R1: o cliente cancela os próprios, o barbeiro os que atende e o gerente os da barbearia.
 * O papel define a faixa da política (R2). Para qualquer outro usuário, o agendamento "não existe".
 */
async function resolve(
  ports: AgendaPorts,
  { appointmentId, userId }: Actor,
): Promise<{ appointment: AppointmentRecord & { bookedAt: Date }; cancelledBy: CancellationActor } | null> {
  const appointment = await ports.appointments.findById(appointmentId)
  if (!appointment) return null
  if (appointment.clientUserId === userId) return { appointment, cancelledBy: 'client' }
  if (appointment.barberUserId === userId) return { appointment, cancelledBy: 'barber' }
  const manager = await ports.catalog.isManager({ barbershopId: appointment.barbershopId, userId })
  return manager ? { appointment, cancelledBy: 'manager' } : null
}

/** R4: quanto o cliente recupera (ou quanto fica retido) se cancelar agora. */
export async function previewCancellation(
  ports: AgendaPorts,
  actor: Actor,
): Promise<Result<CancellationPreview, NotFound | 'INVALID_STATUS' | 'ALREADY_STARTED'>> {
  const found = await resolve(ports, actor)
  if (!found) return fail('APPOINTMENT_NOT_FOUND')
  const plan = planCancellation({ ...found.appointment, now: ports.clock.now(), cancelledBy: found.cancelledBy })
  if (!plan.ok) return plan
  return ok({ ...plan.value, cancelledBy: found.cancelledBy, paymentMethod: found.appointment.paymentMethod })
}

const byWhom: Record<CancellationActor, string> = {
  client: 'pelo cliente',
  barber: 'pelo barbeiro',
  manager: 'pela gerência',
  system: 'pelo sistema',
}

export const saoPauloWhen = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

/**
 * R1–R5: cancela (só se ainda pendente ou confirmado), acerta o dinheiro pela porta de pagamentos
 * (R6, R7; #64) e avisa os gerentes da barbearia (R5), menos quem cancelou. Quando quem cancela é o
 * barbeiro ou um gerente, o cliente também é avisado.
 */
export async function cancelAppointment(
  ports: AgendaPorts,
  actor: Actor,
): Promise<Result<CancellationPreview, NotFound | 'INVALID_STATUS' | 'ALREADY_STARTED'>> {
  const found = await resolve(ports, actor)
  if (!found) return fail('APPOINTMENT_NOT_FOUND')
  const { appointment, cancelledBy } = found
  const now = ports.clock.now()
  const plan = planCancellation({ ...appointment, now, cancelledBy })
  if (!plan.ok) return plan

  const cancelled = await ports.appointments.cancel({
    appointmentId: appointment.id,
    from: appointment.status,
    cancelledAt: now,
    cancelledBy,
    cancelledByUserId: actor.userId,
    refundablePercentage: plan.value.refundablePercentage,
  })
  if (!cancelled) return fail('INVALID_STATUS')

  try {
    await ports.settlement.settle({
      ...plan.value,
      appointmentId: appointment.id,
      barbershopId: appointment.barbershopId,
      clientUserId: appointment.clientUserId,
      paymentMethod: appointment.paymentMethod,
      priceCents: appointment.priceCents,
      cancelledAt: now,
      cancelledBy,
    })
  } catch (error) {
    // O cancelamento já está gravado e não volta atrás: o acerto que falhou (reembolso ou cobrança,
    // R6, R7) vai para o relatório de erros para ser tratado à mão, e os avisos (R5) saem mesmo assim.
    ports.errors.capture(error, { step: 'cancellation_settlement', appointmentId: appointment.id })
  }

  const [labeled] = await withLabels(ports, [appointment])
  const managers = (await ports.catalog.managerIds(appointment.barbershopId)).filter((id) => id !== actor.userId)
  const service = labeled?.serviceName ?? 'agendamento'
  const where =
    `com ${labeled?.barberName ?? 'barbeiro'} na ${labeled?.barbershopName ?? 'barbearia'}, ` +
    `${saoPauloWhen.format(appointment.startsAt)}.`
  const noticeFor = (userId: string, subject: string) => ({
    userId,
    kind: 'appointment_cancelled' as const,
    message: `Cancelado ${byWhom[cancelledBy]}: ${subject} ${where}`,
    barbershopId: appointment.barbershopId,
    appointmentId: appointment.id,
  })
  const warnClient = cancelledBy !== 'client' && appointment.clientUserId !== actor.userId
  await ports.notices.publish([
    ...managers
      // O cliente que também é gerente recebe só o aviso de cliente.
      .filter((userId) => !(warnClient && userId === appointment.clientUserId))
      .map((userId) => noticeFor(userId, `${service} de ${labeled?.clientName ?? 'cliente'}`)),
    ...(warnClient ? [noticeFor(appointment.clientUserId, service)] : []),
  ])

  return ok({ ...plan.value, cancelledBy, paymentMethod: appointment.paymentMethod })
}
