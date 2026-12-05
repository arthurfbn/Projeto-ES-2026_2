import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import { reviewErrorMessages, reviewRequestSchema, type ReviewResponse } from '@shavey/contracts'
import { parseBodyOrReply } from '../../../shared/http/validation'
import { reviewAppointment } from '../app/review'
import type { AgendaPorts } from '../app/ports'

const paramsSchema = z.object({ appointmentId: z.uuid() })

/**
 * R19: POST /appointments/:appointmentId/review. Só o cliente do agendamento; para os demais, 404.
 * Não concluído ou já avaliado → 409; nota ou comentário inválidos → 400 no campo.
 */
export function registerReviewRoutes(
  app: FastifyInstance,
  ports: AgendaPorts,
  requireUser: preHandlerAsyncHookHandler,
): void {
  app.post('/appointments/:appointmentId/review', { preHandler: requireUser }, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = paramsSchema.safeParse(request.params)
    if (!params.success) {
      return reply.code(404).send({ error: 'APPOINTMENT_NOT_FOUND', message: reviewErrorMessages.APPOINTMENT_NOT_FOUND })
    }
    const input = parseBodyOrReply(reviewRequestSchema, request.body, reply)
    if (!input) return reply

    const result = await reviewAppointment(ports, { appointmentId: params.data.appointmentId, userId: request.user.id, ...input })
    if (result.ok) {
      const body: ReviewResponse = { review: result.value }
      return reply.code(201).send(body)
    }
    const message = reviewErrorMessages[result.error]
    if (result.error === 'APPOINTMENT_NOT_FOUND') return reply.code(404).send({ error: result.error, message })
    if (result.error === 'INVALID_RATING') return reply.code(400).send({ error: result.error, message, fields: { rating: message } })
    if (result.error === 'INVALID_COMMENT') return reply.code(400).send({ error: result.error, message, fields: { comment: message } })
    return reply.code(409).send({ error: result.error, message })
  })
}
