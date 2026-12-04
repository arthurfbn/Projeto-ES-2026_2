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
  /** Spec 004, R12: a contestação mais recente da cobrança; null = nunca contestada. */
  dispute: z.object({ id: z.uuid(), status: z.enum(['open', 'accepted', 'rejected']) }).nullable(),
})

export const outstandingChargesResponseSchema = z.object({
  charges: z.array(outstandingChargeSchema),
  totalCents: z.number().int(),
})

/** POST /outstanding-charges/:chargeId/checkout (o cliente quita online): a URL do Checkout. */
export const chargeCheckoutResponseSchema = z.object({ checkoutUrl: z.url() })

/** GET /barbershops/:barbershopId/outstanding-charges: gerente vê todas; barbeiro, as dos agendamentos dele. */
export const barbershopChargesResponseSchema = z.object({
  charges: z.array(outstandingChargeSchema.extend({ clientName: z.string() })),
})

/** POST /barbershops/:barbershopId/outstanding-charges/:chargeId/settle: quitação no local (R9). */
export const settleChargeRequestSchema = z
  .object({ method: z.enum(['cash', 'card', 'pix'], 'Escolha a forma: dinheiro, cartão ou Pix.') })
  .strict()

export const settleChargeResponseSchema = z.object({ charge: z.object({ id: z.uuid(), status: z.literal('settled') }) })

export const chargeErrorMessages = {
  CHARGE_NOT_FOUND: 'Cobrança não encontrada.',
  ALREADY_SETTLED: 'Esta cobrança já foi quitada.',
  PAYMENT_UNAVAILABLE: 'O pagamento online não está disponível agora. Quite no local com o barbeiro ou o gerente.',
} as const

export type OutstandingChargeReason = z.infer<typeof outstandingChargeReasonSchema>
export type OutstandingCharge = z.infer<typeof outstandingChargeSchema>
export type OutstandingChargesResponse = z.infer<typeof outstandingChargesResponseSchema>
export type ChargeCheckoutResponse = z.infer<typeof chargeCheckoutResponseSchema>
export type BarbershopChargesResponse = z.infer<typeof barbershopChargesResponseSchema>
export type SettleChargeRequest = z.input<typeof settleChargeRequestSchema>
export type SettleChargeResponse = z.infer<typeof settleChargeResponseSchema>
