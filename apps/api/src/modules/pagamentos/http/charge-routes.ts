import type { FastifyInstance, FastifyReply, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import {
  chargeErrorMessages,
  settleChargeRequestSchema,
  type BarbershopChargesResponse,
  type ChargeCheckoutResponse,
  type OutstandingChargesResponse,
  type SettleChargeResponse,
} from '@shavey/contracts'
import type { Clock } from '../../../shared/clock'
import { parseBodyOrReply } from '../../../shared/http/validation'
import { webBaseUrl } from '../../../shared/http/web-base-url'
import { barbershopCharges, settleChargeOnSite, startChargeCheckout } from '../app/charges'
import type {
  AppointmentSummaries,
  AppointmentSummary,
  ChargeCatalog,
  DisputeRepository,
  OutstandingChargeRecord,
  OutstandingChargeRepository,
  PaymentGateway,
  PaymentRepository,
  UserNames,
} from '../app/ports'
import { myOutstandingCharges } from '../app/settlement'

export type ChargeRoutePorts = {
  charges: OutstandingChargeRepository
  /** R12: a situação da contestação de cada cobrança. */
  disputes: DisputeRepository
  payments: PaymentRepository
  appointments: AppointmentSummaries
  catalog: ChargeCatalog
  users: UserNames
  gateway: PaymentGateway | null
  clock: Clock
}

type ErrorCode = keyof typeof chargeErrorMessages

const chargeParams = z.object({ chargeId: z.uuid() })
const shopChargeParams = z.object({ barbershopId: z.uuid(), chargeId: z.uuid() })
const shopParams = z.object({ barbershopId: z.uuid() })

function sendError(reply: FastifyReply, error: ErrorCode) {
  const message = chargeErrorMessages[error]
  if (error === 'CHARGE_NOT_FOUND') return reply.code(404).send({ error, message })
  if (error === 'PAYMENT_UNAVAILABLE') return reply.code(503).send({ error, message })
  return reply.code(409).send({ error, message })
}

type DisputeState = { id: string; status: 'open' | 'accepted' | 'rejected' } | null

const toBody = (charge: OutstandingChargeRecord, appointment: AppointmentSummary | null, dispute: DisputeState) => ({
  id: charge.id,
  amountCents: charge.amountCents,
  reason: charge.reason,
  createdAt: charge.createdAt.toISOString(),
  barbershop: { id: charge.barbershopId, name: appointment?.barbershopName ?? '' },
  appointment: appointment
    ? { id: charge.appointmentId, startsAt: appointment.startsAt.toISOString(), serviceName: appointment.serviceName }
    : null,
  dispute,
})

/** Spec 004, R7–R9: cobranças em aberto do cliente e da barbearia, e a quitação online ou no local. */
export function registerChargeRoutes(
  app: FastifyInstance,
  ports: ChargeRoutePorts,
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }

  // R7: as do cliente (só as dele: a consulta é pela sessão).
  app.get('/me/outstanding-charges', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const charges = await myOutstandingCharges(ports, request.user.id)
    const disputes = await ports.disputes.latestForCharges(charges.map((charge) => charge.id))
    const body: OutstandingChargesResponse = {
      charges: charges.map((charge) => toBody(charge, charge.appointment, disputes.get(charge.id) ?? null)),
      totalCents: charges.reduce((total, charge) => total + charge.amountCents, 0),
    }
    return reply.send(body)
  })

  // R9: o cliente quita online a própria cobrança.
  app.post('/outstanding-charges/:chargeId/checkout', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = chargeParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'CHARGE_NOT_FOUND')

    const result = await startChargeCheckout(ports, {
      chargeId: params.data.chargeId,
      userId: request.user.id,
      webBaseUrl: webBaseUrl(request),
    })
    if (!result.ok) return sendError(reply, result.error)
    const body: ChargeCheckoutResponse = result.value
    return reply.send(body)
  })

  // R9: as da barbearia, para quitar no local (gerente: todas; barbeiro: as dos agendamentos dele).
  app.get('/barbershops/:barbershopId/outstanding-charges', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = shopParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'CHARGE_NOT_FOUND')

    const charges = await barbershopCharges(ports, { barbershopId: params.data.barbershopId, userId: request.user.id })
    const disputes = await ports.disputes.latestForCharges(charges.map((charge) => charge.id))
    const body: BarbershopChargesResponse = {
      charges: charges.map((charge) => ({
        ...toBody(charge, charge.appointment, disputes.get(charge.id) ?? null),
        clientName: charge.clientName,
      })),
    }
    return reply.send(body)
  })

  // R9: quitação no local, pelo barbeiro do agendamento ou por um gerente.
  app.post('/barbershops/:barbershopId/outstanding-charges/:chargeId/settle', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = shopChargeParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'CHARGE_NOT_FOUND')
    const input = parseBodyOrReply(settleChargeRequestSchema, request.body, reply)
    if (!input) return reply

    const result = await settleChargeOnSite(ports, { ...params.data, userId: request.user.id, method: input.method })
    if (!result.ok) return sendError(reply, result.error)
    const body: SettleChargeResponse = { charge: result.value }
    return reply.send(body)
  })
}
