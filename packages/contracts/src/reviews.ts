import { z } from 'zod'

/**
 * Avaliação (spec 004, R19): o cliente dá nota de 1 a 5 e comentário opcional a um agendamento
 * concluído dele, uma vez. Rota: POST /appointments/:appointmentId/review.
 */

export const REVIEW_COMMENT_MAX_LENGTH = 500

const ratingMessage = 'Escolha uma nota de 1 a 5.'
const commentMessage = `Comentário de até ${REVIEW_COMMENT_MAX_LENGTH} caracteres.`

export const reviewRequestSchema = z
  .object({
    rating: z.number().refine((value) => Number.isInteger(value) && value >= 1 && value <= 5, ratingMessage),
    comment: z.string().trim().max(REVIEW_COMMENT_MAX_LENGTH, commentMessage).nullable().default(null),
  })
  .strict()

export const reviewSchema = z.object({
  rating: z.number().int(),
  /** null = sem comentário. */
  comment: z.string().nullable(),
})

export const reviewResponseSchema = z.object({ review: reviewSchema })

export const reviewErrorMessages = {
  APPOINTMENT_NOT_FOUND: 'Agendamento não encontrado.',
  NOT_COMPLETED: 'Só dá para avaliar um atendimento concluído.',
  ALREADY_REVIEWED: 'Você já avaliou este atendimento.',
  INVALID_RATING: ratingMessage,
  INVALID_COMMENT: commentMessage,
} as const

export type ReviewRequest = z.input<typeof reviewRequestSchema>
export type Review = z.infer<typeof reviewSchema>
export type ReviewResponse = z.infer<typeof reviewResponseSchema>
