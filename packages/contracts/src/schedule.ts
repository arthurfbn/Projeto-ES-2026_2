import { z } from 'zod'
import { appointmentStatusSchema, paymentMethodSchema } from './appointments'
import { periodSchema } from './reschedule'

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

/** GET /me/appointments?como=cliente — de hoje em diante; `role` diz se marcou ou atende. */
export const myAppointmentsQuerySchema = z.object({ como: z.literal('cliente').optional() }).strict()
export const myAppointmentSchema = scheduleAppointmentSchema.extend({ role: scheduleRoleSchema })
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
