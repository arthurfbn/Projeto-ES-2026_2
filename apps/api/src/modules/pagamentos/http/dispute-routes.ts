import type { FastifyInstance, FastifyReply, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import {
  acceptDisputeRequestSchema,
  disputeErrorMessages,
  openDisputeRequestSchema,
  type ChargeDisputeListResponse,
  type ChargeDisputeResponse,
} from '@shavey/contracts'
import type { Clock } from '../../../shared/clock'
import { parseBodyOrReply } from '../../../shared/http/validation'
import { acceptDispute, barbershopDisputes, openDispute, rejectDispute } from '../app/disputes'
import type {
  AppointmentSummaries,
  ChargeCatalog,
  DisputeRepository,
  OutstandingChargeRepository,
  UserNames,
} from '../app/ports'

type ErrorCode = keyof typeof disputeErrorMessages

const chargeParams = z.object({ chargeId: z.uuid() })
const shopParams = z.object({ barbershopId: z.uuid() })
const disputeParams = shopParams.extend({ disputeId: z.uuid() })

function sendError(reply: FastifyReply, error: ErrorCode) {
  const message = disputeErrorMessages[error]
  if (error === 'CHARGE_NOT_FOUND' || error === 'DISPUTE_NOT_FOUND') return reply.code(404).send({ error, message })
  if (error === 'INVALID_NOTE') return reply.code(400).send({ error, message, fields: { note: message } })
  return reply.code(409).send({ error, message })
}

/** Spec 004, R12: o cliente contesta; o gerente da barbearia vê e decide. */
export function registerDisputeRoutes(
  app: FastifyInstance,
  ports: {
    disputes: DisputeRepository
    charges: OutstandingChargeRepository
    appointments: AppointmentSummaries
    catalog: ChargeCatalog
    users: UserNames
    clock: Clock
  },
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }

  app.post('/outstanding-charges/:chargeId/disputes', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = chargeParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'CHARGE_NOT_FOUND')
    const input = parseBodyOrReply(openDisputeRequestSchema, request.body ?? {}, reply)
    if (!input) return reply

    const result = await openDispute(ports, { chargeId: params.data.chargeId, userId: request.user.id, note: input.note })
    if (!result.ok) return sendError(reply, result.error)
    const body: ChargeDisputeResponse = { dispute: result.value }
    return reply.code(201).send(body)
  })

  app.get('/barbershops/:barbershopId/disputes', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = shopParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'DISPUTE_NOT_FOUND')

    const result = await barbershopDisputes(ports, { barbershopId: params.data.barbershopId, userId: request.user.id })
    if (!result.ok) return reply.code(403).send({ error: result.error, message: 'Só gerentes desta barbearia decidem contestações.' })
    const body: ChargeDisputeListResponse = {
      disputes: result.value.map((dispute) => ({
        id: dispute.id,
        status: dispute.status,
        note: dispute.note,
        createdAt: dispute.createdAt.toISOString(),
        client: { id: dispute.clientUserId, name: dispute.clientName },
        charge: {
          id: dispute.charge.id,
          amountCents: dispute.charge.amountCents,
          reason: dispute.charge.reason,
          createdAt: dispute.charge.createdAt.toISOString(),
          barbershop: { id: dispute.charge.barbershopId, name: dispute.appointment?.barbershopName ?? '' },
          appointment: dispute.appointment
            ? {
                id: dispute.charge.appointmentId,
                startsAt: dispute.appointment.startsAt.toISOString(),
                serviceName: dispute.appointment.serviceName,
              }
            : null,
        },
      })),
    }
    return reply.send(body)
  })

  app.post('/barbershops/:barbershopId/disputes/:disputeId/accept', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = disputeParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'DISPUTE_NOT_FOUND')
    const input = parseBodyOrReply(acceptDisputeRequestSchema, request.body, reply)
    if (!input) return reply

    const result = await acceptDispute(ports, { ...params.data, userId: request.user.id, method: input.method })
    if (!result.ok) return sendError(reply, result.error)
    const body: ChargeDisputeResponse = { dispute: result.value }
    return reply.send(body)
  })

  app.post('/barbershops/:barbershopId/disputes/:disputeId/reject', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = disputeParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'DISPUTE_NOT_FOUND')

    const result = await rejectDispute(ports, { ...params.data, userId: request.user.id })
    if (!result.ok) return sendError(reply, result.error)
    const body: ChargeDisputeResponse = { dispute: result.value }
    return reply.send(body)
  })
}
