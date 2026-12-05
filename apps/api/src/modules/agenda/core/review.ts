import { fail, ok, type Result } from '../../../shared/result'
import type { AppointmentStatus } from './booking'

/**
 * Avaliação (spec 004, R19; CONTEXT "Avaliação"): o cliente dá nota de 1 a 5 e comentário opcional
 * a um agendamento **concluído** dele. Uma por agendamento (UNIQUE no banco); não é editada.
 */

/** Tamanho máximo do comentário (decisão de 04/12). */
export const COMMENT_MAX_LENGTH = 500

export type NewReview = { rating: number; comment: string | null }

export function planReview(input: {
  appointment: { status: AppointmentStatus; clientUserId: string }
  userId: string
  rating: number
  comment: string | null
}): Result<NewReview, 'APPOINTMENT_NOT_FOUND' | 'NOT_COMPLETED' | 'INVALID_RATING' | 'INVALID_COMMENT'> {
  // Agendamento de outro cliente "não existe" para quem pede (skill seguranca-authz).
  if (input.appointment.clientUserId !== input.userId) return fail('APPOINTMENT_NOT_FOUND')
  if (input.appointment.status !== 'completed') return fail('NOT_COMPLETED')
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) return fail('INVALID_RATING')

  const comment = input.comment?.trim() || null
  if (comment && comment.length > COMMENT_MAX_LENGTH) return fail('INVALID_COMMENT')
  return ok({ rating: input.rating, comment })
}
