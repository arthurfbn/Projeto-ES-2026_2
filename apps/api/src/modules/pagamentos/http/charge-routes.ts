import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { OutstandingChargesResponse } from '@shavey/contracts'
import { myOutstandingCharges } from '../app/settlement'
import type { AppointmentSummaries, OutstandingChargeRepository } from '../app/ports'

/** Spec 004, R7: o cliente vê as próprias cobranças em aberto (só as dele: a consulta é pela sessão). */
export function registerChargeRoutes(
  app: FastifyInstance,
  ports: { charges: OutstandingChargeRepository; appointments: AppointmentSummaries },
  requireUser: preHandlerAsyncHookHandler,
): void {
  app.get('/me/outstanding-charges', { preHandler: requireUser }, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const charges = await myOutstandingCharges(ports, request.user.id)
    const body: OutstandingChargesResponse = {
      charges: charges.map((charge) => ({
        id: charge.id,
        amountCents: charge.amountCents,
        reason: charge.reason,
        createdAt: charge.createdAt.toISOString(),
        barbershop: { id: charge.barbershopId, name: charge.appointment?.barbershopName ?? '' },
        appointment: charge.appointment
          ? { id: charge.appointmentId, startsAt: charge.appointment.startsAt.toISOString(), serviceName: charge.appointment.serviceName }
          : null,
      })),
      totalCents: charges.reduce((total, charge) => total + charge.amountCents, 0),
    }
    return reply.send(body)
  })
}
