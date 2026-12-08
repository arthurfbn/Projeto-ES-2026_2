import type { FastifyInstance, FastifyReply, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import {
  closureErrorMessages,
  createClosureRequestSchema,
  type Closure,
  type ClosureListResponse,
  type CreateClosureResponse,
} from '@shavey/contracts'
import { parseBodyOrReply } from '../../../shared/http/validation'
import { closeSchedule, listClosures, removeClosure } from '../app/closure'
import type { AgendaPorts, ClosureRecord } from '../app/ports'

const paramsSchema = z.object({ closureId: z.uuid() })
type ErrorCode = keyof typeof closureErrorMessages

function sendError(reply: FastifyReply, error: ErrorCode) {
  const body = { error, message: closureErrorMessages[error] }
  if (error === 'MEMBERSHIP_NOT_FOUND' || error === 'CLOSURE_NOT_FOUND') return reply.code(404).send(body)
  return reply.code(400).send({ ...body, fields: { endsAt: body.message } })
}

async function toBody(ports: AgendaPorts, closures: ClosureRecord[]): Promise<Closure[]> {
  const ids = [...new Set(closures.flatMap((closure) => (closure.barbershopId ? [closure.barbershopId] : [])))]
  const { barbershops } = await ports.catalog.labels({ barbershopIds: ids, serviceIds: [] })
  return closures.map(({ barbershopId, startsAt, endsAt, id }) => ({
    id,
    barbershop: barbershopId ? { id: barbershopId, name: barbershops.get(barbershopId) ?? '' } : null,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
  }))
}

/** Spec 004, R13: o próprio barbeiro fecha, lista e reabre a agenda. */
export function registerClosureRoutes(
  app: FastifyInstance,
  ports: AgendaPorts,
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }

  app.get('/me/schedule-closures', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const body: ClosureListResponse = { closures: await toBody(ports, await listClosures(ports, request.user.id)) }
    return reply.send(body)
  })

  app.post('/me/schedule-closures', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const input = parseBodyOrReply(createClosureRequestSchema, request.body, reply)
    if (!input) return reply

    const result = await closeSchedule(ports, {
      userId: request.user.id,
      ...(input.barbershopId ? { barbershopId: input.barbershopId } : {}),
      startsAt: new Date(input.startsAt),
      endsAt: new Date(input.endsAt),
    })
    if (!result.ok) return sendError(reply, result.error)
    const [closure] = await toBody(ports, [result.value.closure])
    if (!closure) return sendError(reply, 'CLOSURE_NOT_FOUND')
    const body: CreateClosureResponse = { closure, cancelledCount: result.value.cancelledCount }
    return reply.code(201).send(body)
  })

  app.delete('/me/schedule-closures/:closureId', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = paramsSchema.safeParse(request.params)
    if (!params.success) return sendError(reply, 'CLOSURE_NOT_FOUND')
    const result = await removeClosure(ports, { closureId: params.data.closureId, userId: request.user.id })
    if (!result.ok) return sendError(reply, result.error)
    return reply.code(204).send()
  })
}
