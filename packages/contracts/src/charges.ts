import { z } from 'zod'

/**
 * Cobranças em aberto (spec 004, R7; ADR-0012): a parte não recuperável do preço de um agendamento
 * não pago que foi cancelado, ou de um não comparecimento. GET /me/outstanding-charges: as do cliente.
 */

export const outstandingChargeReasonSchema = z.enum(['late_cancellation', 'no_show'])

export const outstandingChargeSchema = z.object({
  id: z.uuid(),
  amountCents: z.number().int(),
  reason: outstandingChargeReasonSchema,
  createdAt: z.iso.datetime(),
  barbershop: z.object({ id: z.uuid(), name: z.string() }),
  /** null só se o agendamento não for encontrado (não deveria acontecer). */
  appointment: z.object({ id: z.uuid(), startsAt: z.iso.datetime(), serviceName: z.string() }).nullable(),
})

export const outstandingChargesResponseSchema = z.object({
  charges: z.array(outstandingChargeSchema),
  totalCents: z.number().int(),
})

export type OutstandingChargeReason = z.infer<typeof outstandingChargeReasonSchema>
export type OutstandingCharge = z.infer<typeof outstandingChargeSchema>
export type OutstandingChargesResponse = z.infer<typeof outstandingChargesResponseSchema>
