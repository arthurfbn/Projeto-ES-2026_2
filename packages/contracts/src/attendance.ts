import { z } from 'zod'
import { appointmentStatusSchema } from './appointments'

/**
 * Atendimento (spec 003, R13, R14): iniciar, concluir e não compareceu, pelo barbeiro do
 * agendamento ou pelo gerente da barbearia. Rotas: POST /appointments/:appointmentId/start,
 * /no-show e /complete.
 */

export const onSitePaymentMethodSchema = z.enum(['cash', 'card', 'pix'])

/** POST …/complete. Pago no local exige a forma (o core responde se faltar); gorjeta opcional. */
export const completeAppointmentRequestSchema = z
  .object({
    method: onSitePaymentMethodSchema.optional(),
    tipCents: z.number().int('Confira o valor da gorjeta.').min(0, 'Confira o valor da gorjeta.').optional(),
  })
  .strict()

export const attendanceResponseSchema = z.object({
  appointment: z.object({ id: z.uuid(), status: appointmentStatusSchema }),
})

export const attendanceErrorMessages = {
  APPOINTMENT_NOT_FOUND: 'Agendamento não encontrado.',
  INVALID_STATUS: 'Este agendamento não permite essa ação agora.',
  TOO_EARLY_TO_START: 'Só dá para iniciar a partir de 15 minutos antes do horário.',
  TOO_EARLY_FOR_NO_SHOW: 'Só dá para marcar não comparecimento a partir do horário marcado.',
  PAYMENT_METHOD_REQUIRED: 'Informe a forma de pagamento: dinheiro, cartão ou Pix.',
  INVALID_TIP: 'Confira o valor da gorjeta.',
} as const

export type OnSitePaymentMethod = z.infer<typeof onSitePaymentMethodSchema>
export type CompleteAppointmentRequest = z.input<typeof completeAppointmentRequestSchema>
export type AttendanceResponse = z.infer<typeof attendanceResponseSchema>
