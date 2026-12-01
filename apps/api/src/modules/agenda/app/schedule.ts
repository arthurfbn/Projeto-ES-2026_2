import { fail, ok, type Result } from '../../../shared/result'
import { scheduleOf, type ScheduleRole } from '../core/schedule'
import { saoPauloDate, saoPauloDayBounds } from '../core/slots'
import type { AgendaPorts, AppointmentRecord } from './ports'

type Labels = { barbershopName: string; serviceName: string; barberName: string; clientName: string }

/** Agendamento com os nomes que a Agenda mostra (barbearia, serviço, barbeiro e cliente). */
export type LabeledAppointment = AppointmentRecord & Labels

export async function withLabels<T extends AppointmentRecord>(ports: AgendaPorts, appointments: T[]): Promise<(T & Labels)[]> {
  const unique = (values: string[]) => [...new Set(values)]
  const [labels, names] = await Promise.all([
    ports.catalog.labels({
      barbershopIds: unique(appointments.map((appointment) => appointment.barbershopId)),
      serviceIds: unique(appointments.map((appointment) => appointment.serviceId)),
    }),
    ports.users.findNamesByIds(
      unique(appointments.flatMap((appointment) => [appointment.clientUserId, appointment.barberUserId])),
    ),
  ])
  return appointments.map((appointment) => ({
    ...appointment,
    barbershopName: labels.barbershops.get(appointment.barbershopId) ?? '',
    serviceName: labels.services.get(appointment.serviceId) ?? '',
    barberName: names.get(appointment.barberUserId) ?? '',
    clientName: names.get(appointment.clientUserId) ?? '',
  }))
}

/**
 * R12: a Agenda do usuário, de hoje (São Paulo) em diante: os que marcou como cliente e os que
 * atende como barbeiro. `only: 'client'` = "Meus agendamentos".
 */
export async function mySchedule(
  ports: AgendaPorts,
  input: { userId: string; only?: ScheduleRole },
): Promise<(LabeledAppointment & { role: ScheduleRole })[]> {
  const today = saoPauloDayBounds(saoPauloDate(ports.clock.now()))
  await ports.appointments.clearExpiredProposals(ports.clock.now())
  const appointments = await ports.appointments.listForUser({ userId: input.userId, from: today.from })
  return scheduleOf(await withLabels(ports, appointments), input.userId, input.only)
}

/** R15: a agenda da barbearia num dia (todos os barbeiros), só para o gerente. */
export async function barbershopSchedule(
  ports: AgendaPorts,
  input: { barbershopId: string; userId: string; date: string },
): Promise<Result<LabeledAppointment[], 'NOT_A_MANAGER'>> {
  if (!(await ports.catalog.isManager(input))) return fail('NOT_A_MANAGER')
  const day = saoPauloDayBounds(input.date)
  await ports.appointments.clearExpiredProposals(ports.clock.now())
  return ok(await withLabels(ports, await ports.appointments.listForBarbershop({ barbershopId: input.barbershopId, ...day })))
}

const RECENT_LIMIT = 10

/** R4: barbearias onde o cliente já agendou, da mais recente para a mais antiga. */
export async function recentBarbershops(ports: AgendaPorts, clientUserId: string): Promise<{ id: string; name: string }[]> {
  const ids = await ports.appointments.recentBarbershopIds({ clientUserId, limit: RECENT_LIMIT })
  const { barbershops } = await ports.catalog.labels({ barbershopIds: ids, serviceIds: [] })
  return ids.flatMap((id) => {
    const name = barbershops.get(id)
    return name ? [{ id, name }] : []
  })
}
