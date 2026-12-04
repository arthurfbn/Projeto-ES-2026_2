import { z } from 'zod'
import { outstandingChargeSchema } from './charges'

/**
 * Contestação (spec 004, R12; ADR-0012): o cliente declara ter pago no local uma cobrança em aberto;
 * um gerente da barbearia aceita (pagamento registrado, cobrança quitada) ou recusa.
 */

export const DISPUTE_NOTE_MAX_LENGTH = 300
const noteMessage = `Comentário de até ${DISPUTE_NOTE_MAX_LENGTH} caracteres.`

export const disputeStatusSchema = z.enum(['open', 'accepted', 'rejected'])

/** POST /outstanding-charges/:chargeId/disputes (o cliente da cobrança). */
export const openDisputeRequestSchema = z
  .object({ note: z.string().trim().max(DISPUTE_NOTE_MAX_LENGTH, noteMessage).nullable().default(null) })
  .strict()

/** POST /barbershops/:barbershopId/disputes/:disputeId/accept (gerente): como o cliente pagou. */
export const acceptDisputeRequestSchema = z
  .object({ method: z.enum(['cash', 'card', 'pix'], 'Escolha a forma: dinheiro, cartão ou Pix.') })
  .strict()

export const chargeDisputeSchema = z.object({
  id: z.uuid(),
  status: disputeStatusSchema,
  note: z.string().nullable(),
  createdAt: z.iso.datetime(),
  client: z.object({ id: z.uuid(), name: z.string() }),
  charge: outstandingChargeSchema.omit({ dispute: true }),
})

export const chargeDisputeResponseSchema = z.object({ dispute: z.object({ id: z.uuid(), status: disputeStatusSchema }) })
/** GET /barbershops/:barbershopId/disputes (gerente): as abertas, para decidir. */
export const chargeDisputeListResponseSchema = z.object({ disputes: z.array(chargeDisputeSchema) })

export const disputeErrorMessages = {
  CHARGE_NOT_FOUND: 'Cobrança não encontrada.',
  ALREADY_SETTLED: 'Esta cobrança já foi quitada.',
  INVALID_NOTE: noteMessage,
  DISPUTE_ALREADY_OPEN: 'Já existe uma contestação em análise para esta cobrança.',
  DISPUTE_NOT_FOUND: 'Contestação não encontrada.',
  ALREADY_DECIDED: 'Esta contestação já foi decidida (ou a cobrança já foi quitada).',
} as const

export type DisputeStatus = z.infer<typeof disputeStatusSchema>
export type OpenDisputeRequest = z.input<typeof openDisputeRequestSchema>
export type AcceptDisputeRequest = z.input<typeof acceptDisputeRequestSchema>
export type ChargeDispute = z.infer<typeof chargeDisputeSchema>
export type ChargeDisputeResponse = z.infer<typeof chargeDisputeResponseSchema>
export type ChargeDisputeListResponse = z.infer<typeof chargeDisputeListResponseSchema>
