import { fail, type Result } from '../../../shared/result'
import { planReview, type NewReview } from '../core/review'
import type { AgendaPorts } from './ports'

/** R19: o cliente avalia o próprio agendamento concluído, uma vez. */
export async function reviewAppointment(
  ports: AgendaPorts,
  input: { appointmentId: string; userId: string; rating: number; comment: string | null },
): Promise<
  Result<NewReview, 'APPOINTMENT_NOT_FOUND' | 'NOT_COMPLETED' | 'ALREADY_REVIEWED' | 'INVALID_RATING' | 'INVALID_COMMENT'>
> {
  const appointment = await ports.appointments.findById(input.appointmentId)
  if (!appointment) return fail('APPOINTMENT_NOT_FOUND')

  const plan = planReview({ appointment, userId: input.userId, rating: input.rating, comment: input.comment })
  if (!plan.ok) return plan

  return ports.appointments.createReview({
    appointmentId: appointment.id,
    barbershopId: appointment.barbershopId,
    clientUserId: appointment.clientUserId,
    review: plan.value,
  })
}
