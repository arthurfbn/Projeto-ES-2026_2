import { z } from 'zod'

/**
 * Bloqueio de cliente (spec 004, R10, R11; ADR-0012). O gerente bloqueia para a barbearia; o barbeiro
 * do atendimento, só para ele. Nasce de uma cobrança em aberto e não cai com a quitação.
 * Rotas em /barbershops/:barbershopId/blocks.
 */

export const blockScopeSchema = z.enum(['barbershop', 'barber'])

/** POST /barbershops/:barbershopId/blocks */
export const createBlockRequestSchema = z.object({ chargeId: z.uuid(), scope: blockScopeSchema }).strict()

export const clientBlockSchema = z.object({
  id: z.uuid(),
  scope: blockScopeSchema,
  client: z.object({ id: z.uuid(), name: z.string() }),
  /** Só no bloqueio de um barbeiro. */
  barber: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
  /** R11: quando a cobrança que motivou o bloqueio foi quitada; null = ainda em aberto. */
  chargeSettledAt: z.iso.datetime().nullable(),
})

export const clientBlockResponseSchema = z.object({ block: clientBlockSchema })
/** GET /barbershops/:barbershopId/blocks: o gerente vê todos; o barbeiro, os dele. */
export const clientBlockListResponseSchema = z.object({ blocks: z.array(clientBlockSchema) })

export const blockErrorMessages = {
  CHARGE_NOT_FOUND: 'Cobrança não encontrada.',
  NO_OPEN_CHARGE: 'Só dá para bloquear um cliente com cobrança em aberto.',
  NOT_ALLOWED: 'O gerente bloqueia para a barbearia; o barbeiro do atendimento, só para ele.',
  ALREADY_BLOCKED: 'Este cliente já está bloqueado.',
  BLOCK_NOT_FOUND: 'Bloqueio não encontrado.',
} as const

export type BlockScope = z.infer<typeof blockScopeSchema>
export type CreateBlockRequest = z.input<typeof createBlockRequestSchema>
export type ClientBlock = z.infer<typeof clientBlockSchema>
export type ClientBlockResponse = z.infer<typeof clientBlockResponseSchema>
export type ClientBlockListResponse = z.infer<typeof clientBlockListResponseSchema>
