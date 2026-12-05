import type { FastifyInstance, FastifyReply, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import { rescheduleErrorMessages, rescheduleRequestSchema, type RescheduleResponse } from '@shavey/contracts'
import { parseBodyOrReply } from '../../../shared/http/validation'
import type { Result } from '../../../shared/result'
import type { AppointmentRecord, AgendaPorts } from '../app/ports'
import { answerProposal, proposeReschedule, rescheduleByClient } from '../app/reschedule'

const paramsSchema = z.object({ appointmentId: z.uuid() })
type ErrorCode = keyof typeof rescheduleErrorMessages
type Rescheduled = Pick<AppointmentRecord, 'id' | 'startsAt' | 'endsAt' | 'proposal'>

function send(reply: FastifyReply, result: Result<Rescheduled, ErrorCode>) {
  if (!result.ok) {
    const body = { error: result.error, message: rescheduleErrorMessages[result.error] }
    return reply.code(result.error === 'APPOINTMENT_NOT_FOUND' ? 404 : 409).send(body)
  }
  const { id, startsAt, endsAt, proposal } = result.value
  const body: RescheduleResponse = {
    appointment: {
      id,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      proposal: proposal ? { startsAt: proposal.startsAt.toISOString(), endsAt: proposal.endsAt.toISOString() } : null,
    },
  }
  return reply.send(body)
}

/** Spec 004, R14–R16: remarcação pelo cliente e proposta do barbeiro. */
export function registerRescheduleRoutes(
  app: FastifyInstance,
  ports: AgendaPorts,
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }
  const notFound = { error: 'APPOINTMENT_NOT_FOUND', message: rescheduleErrorMessages.APPOINTMENT_NOT_FOUND }

  for (const [path, run] of [
    ['reschedule', rescheduleByClient],
    ['reschedule-proposal', proposeReschedule],
  ] as const) {
    app.post(`/appointments/:appointmentId/${path}`, auth, async (request, reply) => {
      if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
      const params = paramsSchema.safeParse(request.params)
      if (!params.success) return reply.code(404).send(notFound)
      const input = parseBodyOrReply(rescheduleRequestSchema, request.body, reply)
      if (!input) return reply
      return send(
        reply,
        await run(ports, { appointmentId: params.data.appointmentId, userId: request.user.id, startsAt: new Date(input.startsAt) }),
      )
    })
  }

  for (const [answer, accept] of [
    ['accept', true],
    ['decline', false],
  ] as const) {
    app.post(`/appointments/:appointmentId/reschedule-proposal/${answer}`, auth, async (request, reply) => {
      if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
      const params = paramsSchema.safeParse(request.params)
      if (!params.success) return reply.code(404).send(notFound)
      return send(reply, await answerProposal(ports, { appointmentId: params.data.appointmentId, userId: request.user.id, accept }))
    })
  }
}
