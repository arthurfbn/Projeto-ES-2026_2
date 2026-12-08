import type { FastifyInstance, FastifyReply, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import {
  blockErrorMessages,
  createBlockRequestSchema,
  type ClientBlock,
  type ClientBlockListResponse,
  type ClientBlockResponse,
} from '@shavey/contracts'
import { parseBodyOrReply } from '../../../shared/http/validation'
import { barbershopBlocks, blockClient, unblockClient, type ClientBlockView } from '../app/blocks'
import type {
  AppointmentSummaries,
  ChargeCatalog,
  ClientBlockRepository,
  OutstandingChargeRepository,
  UserNames,
} from '../app/ports'

type ErrorCode = keyof typeof blockErrorMessages

const shopParams = z.object({ barbershopId: z.uuid() })
const blockParams = shopParams.extend({ blockId: z.uuid() })

function sendError(reply: FastifyReply, error: ErrorCode) {
  const message = blockErrorMessages[error]
  if (error === 'CHARGE_NOT_FOUND' || error === 'BLOCK_NOT_FOUND') return reply.code(404).send({ error, message })
  if (error === 'NOT_ALLOWED') return reply.code(403).send({ error, message })
  return reply.code(409).send({ error, message })
}

const toBody = (block: ClientBlockView): ClientBlock => ({
  id: block.id,
  scope: block.scope,
  client: { id: block.clientUserId, name: block.clientName },
  barber: block.barberUserId ? { id: block.barberUserId, name: block.barberName ?? '' } : null,
  createdAt: block.createdAt.toISOString(),
  chargeSettledAt: block.chargeSettledAt?.toISOString() ?? null,
})

/** Spec 004, R10, R11: bloquear, listar e desbloquear clientes (gerente e barbeiro da barbearia). */
export function registerBlockRoutes(
  app: FastifyInstance,
  ports: {
    blocks: ClientBlockRepository
    charges: OutstandingChargeRepository
    appointments: AppointmentSummaries
    catalog: ChargeCatalog
    users: UserNames
  },
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }
  const base = '/barbershops/:barbershopId/blocks'

  app.post(base, auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = shopParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'CHARGE_NOT_FOUND')
    const input = parseBodyOrReply(createBlockRequestSchema, request.body, reply)
    if (!input) return reply

    const result = await blockClient(ports, { ...params.data, ...input, userId: request.user.id })
    if (!result.ok) return sendError(reply, result.error)
    const body: ClientBlockResponse = { block: toBody(result.value) }
    return reply.code(201).send(body)
  })

  app.get(base, auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = shopParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'BLOCK_NOT_FOUND')
    const blocks = await barbershopBlocks(ports, { barbershopId: params.data.barbershopId, userId: request.user.id })
    const body: ClientBlockListResponse = { blocks: blocks.map(toBody) }
    return reply.send(body)
  })

  app.delete(`${base}/:blockId`, auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = blockParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'BLOCK_NOT_FOUND')
    const result = await unblockClient(ports, { ...params.data, userId: request.user.id })
    if (!result.ok) return sendError(reply, result.error)
    return reply.code(204).send()
  })
}
