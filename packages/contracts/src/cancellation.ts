import { z } from 'zod'
import { paymentMethodSchema } from './appointments'

/**
 * Cancelamento (spec 004, R1–R4; ADR-0012). GET /appointments/:appointmentId/cancellation mostra a
 * prévia; POST /appointments/:appointmentId/cancel cancela. Valores em centavos.
 */

export const cancellationActorSchema = z.enum(['client', 'barber', 'manager', 'system'])

export const cancellationSchema = z.object({
  /** Percentual do preço congelado que o cliente recupera (R2). */
  refundablePercentage: z.number().int().min(0).max(100),
  refundableCents: z.number().int(),
  /** Parte que fica com a barbearia: retida do pagamento online ou cobrança em aberto (#64). */
  retainedCents: z.number().int(),
  cancelledBy: cancellationActorSchema,
  paymentMethod: paymentMethodSchema,
})

export const cancellationPreviewResponseSchema = z.object({ cancellation: cancellationSchema })
export const cancelAppointmentResponseSchema = z.object({
  appointment: z.object({ id: z.uuid(), status: z.literal('cancelled') }),
  cancellation: cancellationSchema,
})

export const cancellationErrorMessages = {
  APPOINTMENT_NOT_FOUND: 'Agendamento não encontrado.',
  INVALID_STATUS: 'Este agendamento não pode mais ser cancelado.',
  ALREADY_STARTED: 'O horário já chegou: não dá mais para cancelar.',
} as const

export type CancellationActor = z.infer<typeof cancellationActorSchema>
export type Cancellation = z.infer<typeof cancellationSchema>
export type CancellationPreviewResponse = z.infer<typeof cancellationPreviewResponseSchema>
export type CancelAppointmentResponse = z.infer<typeof cancelAppointmentResponseSchema>
