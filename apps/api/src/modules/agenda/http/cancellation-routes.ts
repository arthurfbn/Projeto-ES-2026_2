import type { FastifyInstance, FastifyReply, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import {
  cancellationErrorMessages,
  type CancelAppointmentResponse,
  type CancellationPreviewResponse,
} from '@shavey/contracts'
import { cancelAppointment, previewCancellation } from '../app/cancellation'
import type { AgendaPorts } from '../app/ports'

const paramsSchema = z.object({ appointmentId: z.uuid() })

function sendError(reply: FastifyReply, error: keyof typeof cancellationErrorMessages) {
  const body = { error, message: cancellationErrorMessages[error] }
  return reply.code(error === 'APPOINTMENT_NOT_FOUND' ? 404 : 409).send(body)
}

/** Spec 004, R1–R4: prévia e cancelamento pelo cliente, barbeiro do agendamento ou gerente. */
export function registerCancellationRoutes(
  app: FastifyInstance,
  ports: AgendaPorts,
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }

  app.get('/appointments/:appointmentId/cancellation', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = paramsSchema.safeParse(request.params)
    if (!params.success) return sendError(reply, 'APPOINTMENT_NOT_FOUND')

    const result = await previewCancellation(ports, { appointmentId: params.data.appointmentId, userId: request.user.id })
    if (!result.ok) return sendError(reply, result.error)
    const body: CancellationPreviewResponse = { cancellation: result.value }
    return reply.send(body)
  })

  app.post('/appointments/:appointmentId/cancel', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = paramsSchema.safeParse(request.params)
    if (!params.success) return sendError(reply, 'APPOINTMENT_NOT_FOUND')

    const result = await cancelAppointment(ports, { appointmentId: params.data.appointmentId, userId: request.user.id })
    if (!result.ok) return sendError(reply, result.error)
    const body: CancelAppointmentResponse = {
      appointment: { id: params.data.appointmentId, status: 'cancelled' },
      cancellation: result.value,
    }
    return reply.send(body)
  })
}
