import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import {
  barbershopScheduleQuerySchema,
  myAppointmentsQuerySchema,
  type BarbershopScheduleResponse,
  type MyAppointmentsResponse,
  type RecentBarbershopsResponse,
  type ScheduleAppointment,
} from '@shavey/contracts'
import { barbershopSchedule, mySchedule, recentBarbershops, type LabeledAppointment } from '../app/schedule'
import type { AgendaPorts } from '../app/ports'

const paramsSchema = z.object({ barbershopId: z.uuid() })

const toBody = (appointment: LabeledAppointment): ScheduleAppointment => ({
  id: appointment.id,
  barbershop: { id: appointment.barbershopId, name: appointment.barbershopName },
  service: { id: appointment.serviceId, name: appointment.serviceName },
  barber: { membershipId: appointment.membershipId, name: appointment.barberName },
  clientName: appointment.clientName,
  startsAt: appointment.startsAt.toISOString(),
  endsAt: appointment.endsAt.toISOString(),
  priceCents: appointment.priceCents,
  durationMinutes: appointment.durationMinutes,
  paymentMethod: appointment.paymentMethod,
  status: appointment.status,
  proposal: appointment.proposal
    ? { startsAt: appointment.proposal.startsAt.toISOString(), endsAt: appointment.proposal.endsAt.toISOString() }
    : null,
})

/**
 * Agenda (R4, R12, R15): cliente vê só os que marcou e barbeiro só os que atende (a consulta é
 * sempre pelo usuário da sessão); a agenda da barbearia é só do gerente.
 */
export function registerScheduleRoutes(
  app: FastifyInstance,
  ports: AgendaPorts,
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }

  app.get('/me/appointments', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const query = myAppointmentsQuerySchema.safeParse(request.query)
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Filtro inválido.' })

    const entries = await mySchedule(ports, {
      userId: request.user.id,
      ...(query.data.como === 'cliente' ? { only: 'client' as const } : {}),
      past: query.data.quando === 'anteriores',
    })
    const body: MyAppointmentsResponse = {
      appointments: entries.map((entry) => ({ ...toBody(entry), role: entry.role, review: entry.review })),
    }
    return reply.send(body)
  })

  app.get('/me/recent-barbershops', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const body: RecentBarbershopsResponse = { barbershops: await recentBarbershops(ports, request.user.id) }
    return reply.send(body)
  })

  app.get('/barbershops/:barbershopId/appointments', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = paramsSchema.safeParse(request.params)
    if (!params.success) return reply.code(404).send({ error: 'BARBERSHOP_NOT_FOUND', message: 'Barbearia não encontrada.' })
    const query = barbershopScheduleQuerySchema.safeParse(request.query)
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Informe uma data válida.' })

    const result = await barbershopSchedule(ports, { ...params.data, ...query.data, userId: request.user.id })
    if (!result.ok) {
      return reply.code(403).send({ error: 'NOT_A_MANAGER', message: 'Só gerentes desta barbearia veem a agenda dela.' })
    }
    const body: BarbershopScheduleResponse = { date: query.data.date, appointments: result.value.map(toBody) }
    return reply.send(body)
  })
}
