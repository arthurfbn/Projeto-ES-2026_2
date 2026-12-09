import { z } from 'zod'

/**
 * Agendamento (spec 003, R9–R11, R16; ADR-0013, ADR-0023). Preço e duração congelados no momento de
 * agendar. No local nasce confirmado; online nasce pendente e o cliente vai ao Checkout do provedor
 * (Stripe de teste), com gorjeta opcional.
 */

export const appointmentStatusSchema = z.enum(['pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show'])
export const paymentMethodSchema = z.enum(['online', 'on_site'])

const tipMessage = 'Informe a gorjeta em reais, sem valor negativo.'

/** POST /barbershops/:barbershopId/appointments. Sem `membershipId` = "qualquer barbeiro". */
export const createAppointmentRequestSchema = z
  .object({
    serviceId: z.uuid('Escolha o serviço.'),
    membershipId: z.uuid().optional(),
    startsAt: z.iso.datetime({ offset: true, message: 'Escolha o horário.' }),
    paymentMethod: paymentMethodSchema,
    /** Só no online (R16): no local, a gorjeta é registrada ao concluir. */
    tipCents: z
      .number()
      .refine((value) => Number.isInteger(value) && value >= 0, tipMessage)
      .optional(),
  })
  .strict()
  .refine((input) => input.paymentMethod === 'online' || input.tipCents === undefined, {
    message: 'Gorjeta no agendamento só no pagamento online.',
    path: ['tipCents'],
  })

export const appointmentSchema = z.object({
  id: z.uuid(),
  barbershopId: z.uuid(),
  serviceId: z.uuid(),
  barber: z.object({ membershipId: z.uuid(), name: z.string() }),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  priceCents: z.number().int(),
  durationMinutes: z.number().int(),
  paymentMethod: paymentMethodSchema,
  status: appointmentStatusSchema,
})

/** Resposta do agendamento. Online: `checkoutUrl` leva ao pagamento; no local: null. */
export const appointmentResponseSchema = z.object({ appointment: appointmentSchema, checkoutUrl: z.url().nullable() })

export const appointmentErrorMessages = {
  SERVICE_NOT_FOUND: 'Serviço não encontrado.',
  SLOT_NOT_AVAILABLE: 'Esse horário não está mais livre. Escolha outro.',
  PAYMENT_UNAVAILABLE: 'O pagamento online não está disponível agora. Escolha pagar no local ou tente mais tarde.',
  INVALID_TIP: tipMessage,
  CLIENT_HAS_OPEN_CHARGES: 'Você tem cobrança em aberto. Quite no Início para voltar a agendar.',
  CLIENT_BLOCKED: 'Você não pode agendar com este barbeiro ou nesta barbearia. Fale com a barbearia.',
  CANNOT_BOOK_SELF: 'Você não pode agendar com você mesmo. Escolha outro barbeiro.',
} as const

/** Spec 004, R8: a mensagem do erro de inadimplência, com o valor devido. */
export function openChargesMessage(openChargesCents: number): string {
  const amount = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(openChargesCents / 100)
  return `Você tem ${amount} em cobranças em aberto. Quite no Início para voltar a agendar.`
}

export type AppointmentStatus = z.infer<typeof appointmentStatusSchema>
export type PaymentMethod = z.infer<typeof paymentMethodSchema>
export type CreateAppointmentRequest = z.input<typeof createAppointmentRequestSchema>
export type Appointment = z.infer<typeof appointmentSchema>
export type AppointmentResponse = z.infer<typeof appointmentResponseSchema>
