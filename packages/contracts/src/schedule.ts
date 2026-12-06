import { z } from 'zod'
import { appointmentStatusSchema, paymentMethodSchema } from './appointments'
import { periodSchema } from './reschedule'
import { reviewSchema } from './reviews'

/** Agenda (spec 003, R4, R12, R15; ADR-0022). Horários em ISO 8601 (UTC); a tela mostra em São Paulo. */

export const scheduleAppointmentSchema = z.object({
  id: z.uuid(),
  barbershop: z.object({ id: z.uuid(), name: z.string() }),
  service: z.object({ id: z.uuid(), name: z.string() }),
  barber: z.object({ membershipId: z.uuid(), name: z.string() }),
  clientName: z.string(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  priceCents: z.number().int(),
  durationMinutes: z.number().int(),
  paymentMethod: paymentMethodSchema,
  status: appointmentStatusSchema,
  /** Proposta de remarcação do barbeiro ainda pendente (spec 004, R15). */
  proposal: periodSchema.nullable(),
})

export const scheduleRoleSchema = z.enum(['client', 'barber'])

/** Quantos agendamentos anteriores a Agenda mostra (os mais recentes). */
export const PAST_APPOINTMENTS_LIMIT = 50

/**
 * GET /me/appointments?como=cliente&quando=anteriores — sem `quando`, de hoje em diante; com
 * `quando=anteriores`, os que começaram antes de hoje, do mais recente ao mais antigo (até
 * PAST_APPOINTMENTS_LIMIT). `role` diz se marcou ou atende.
 */
export const myAppointmentsQuerySchema = z
  .object({ como: z.literal('cliente').optional(), quando: z.literal('anteriores').optional() })
  .strict()
export const myAppointmentSchema = scheduleAppointmentSchema.extend({
  role: scheduleRoleSchema,
  /** R19: avaliação do cliente; null = ainda não avaliado (ou não concluído). */
  review: reviewSchema.nullable(),
})
export const myAppointmentsResponseSchema = z.object({ appointments: z.array(myAppointmentSchema) })

/** GET /barbershops/:barbershopId/appointments?date=AAAA-MM-DD — só gerente da barbearia. */
export const barbershopScheduleQuerySchema = z.object({ date: z.iso.date('Informe uma data válida.') }).strict()
export const barbershopScheduleResponseSchema = z.object({
  date: z.string(),
  appointments: z.array(scheduleAppointmentSchema),
})

/** GET /me/recent-barbershops — onde o cliente já agendou, da mais recente para a mais antiga (R4). */
export const recentBarbershopsResponseSchema = z.object({
  barbershops: z.array(z.object({ id: z.uuid(), name: z.string() })),
})

export type ScheduleAppointment = z.infer<typeof scheduleAppointmentSchema>
export type ScheduleRole = z.infer<typeof scheduleRoleSchema>
export type MyAppointment = z.infer<typeof myAppointmentSchema>
export type MyAppointmentsResponse = z.infer<typeof myAppointmentsResponseSchema>
export type BarbershopScheduleResponse = z.infer<typeof barbershopScheduleResponseSchema>
export type RecentBarbershopsResponse = z.infer<typeof recentBarbershopsResponseSchema>
