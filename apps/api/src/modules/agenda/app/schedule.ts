import { fail, ok, type Result } from '../../../shared/result'
import type { NewReview } from '../core/review'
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

/** Quantos agendamentos anteriores a Agenda mostra (os mais recentes; contrato PAST_APPOINTMENTS_LIMIT). */
const PAST_LIMIT = 50

export type MyScheduleEntry = LabeledAppointment & { role: ScheduleRole; review: NewReview | null }

/**
 * R12, R19: a Agenda do usuário: os que marcou como cliente e os que atende como barbeiro, com a
 * avaliação de cada um. Sem `past`, de hoje (São Paulo) em diante, do mais cedo ao mais tarde; com
 * `past`, os que começaram antes de hoje, do mais recente ao mais antigo (decisão de 04/12: é por
 * eles que o cliente avalia um atendimento de outro dia). `only: 'client'` = "Meus agendamentos".
 */
export async function mySchedule(
  ports: AgendaPorts,
  input: { userId: string; only?: ScheduleRole; past?: boolean },
): Promise<MyScheduleEntry[]> {
  const today = saoPauloDayBounds(saoPauloDate(ports.clock.now()))
  await ports.appointments.clearExpiredProposals(ports.clock.now())
  const appointments = input.past
    ? await ports.appointments.listPastForUser({ userId: input.userId, before: today.from, limit: PAST_LIMIT })
    : await ports.appointments.listForUser({ userId: input.userId, from: today.from })

  const [labeled, reviews] = await Promise.all([
    withLabels(ports, appointments),
    ports.appointments.reviewsFor(appointments.map((appointment) => appointment.id)),
  ])
  const entries = scheduleOf(labeled, input.userId, input.only).map((entry) => ({
    ...entry,
    review: reviews.get(entry.id) ?? null,
  }))
  return input.past ? entries.reverse() : entries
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
