import type { FastifyInstance, FastifyReply, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import {
  attendanceErrorMessages,
  completeAppointmentRequestSchema,
  type AttendanceResponse,
} from '@shavey/contracts'
import { parseBodyOrReply } from '../../../shared/http/validation'
import type { Result } from '../../../shared/result'
import { completeAppointment, markNoShow, startAppointment } from '../app/attendance'
import type { AgendaPorts } from '../app/ports'
import type { AppointmentStatus } from '../core/booking'

const paramsSchema = z.object({ appointmentId: z.uuid() })
type ErrorCode = keyof typeof attendanceErrorMessages

function send(reply: FastifyReply, appointmentId: string, result: Result<AppointmentStatus, ErrorCode>) {
  if (result.ok) {
    const body: AttendanceResponse = { appointment: { id: appointmentId, status: result.value } }
    return reply.send(body)
  }
  const body = { error: result.error, message: attendanceErrorMessages[result.error] }
  if (result.error === 'APPOINTMENT_NOT_FOUND') return reply.code(404).send(body)
  if (result.error === 'PAYMENT_METHOD_REQUIRED' || result.error === 'INVALID_TIP') return reply.code(400).send(body)
  // Conflito com o estado ou o horário do agendamento.
  return reply.code(409).send(body)
}

/** R13, R14: barbeiro do agendamento ou gerente da barbearia inicia, conclui ou marca não compareceu. */
export function registerAttendanceRoutes(
  app: FastifyInstance,
  ports: AgendaPorts,
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }
  const notFound = { error: 'APPOINTMENT_NOT_FOUND', message: attendanceErrorMessages.APPOINTMENT_NOT_FOUND }

  app.post('/appointments/:appointmentId/start', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = paramsSchema.safeParse(request.params)
    if (!params.success) return reply.code(404).send(notFound)
    const actor = { appointmentId: params.data.appointmentId, userId: request.user.id }
    return send(reply, actor.appointmentId, await startAppointment(ports, actor))
  })

  app.post('/appointments/:appointmentId/no-show', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = paramsSchema.safeParse(request.params)
    if (!params.success) return reply.code(404).send(notFound)
    const actor = { appointmentId: params.data.appointmentId, userId: request.user.id }
    return send(reply, actor.appointmentId, await markNoShow(ports, actor))
  })

  app.post('/appointments/:appointmentId/complete', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = paramsSchema.safeParse(request.params)
    if (!params.success) return reply.code(404).send(notFound)
    const input = parseBodyOrReply(completeAppointmentRequestSchema, request.body, reply)
    if (!input) return reply

    const actor = { appointmentId: params.data.appointmentId, userId: request.user.id }
    return send(reply, actor.appointmentId, await completeAppointment(ports, { ...actor, ...input }))
  })
}
