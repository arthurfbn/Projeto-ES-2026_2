/**
 * Agenda do usuário (spec 003, R12): os agendamentos que ele marcou como cliente e os que atende
 * como barbeiro, sempre distinguidos.
 */

export type ScheduleRole = 'client' | 'barber'

type Owned = { clientUserId: string; barberUserId: string; startsAt: Date }

/**
 * Marca cada agendamento do usuário como `client` (marcou) ou `barber` (atende) e ordena por
 * horário. Com `only`, fica só um dos lados ("Meus agendamentos" = só os de cliente).
 */
export function scheduleOf<T extends Owned>(
  appointments: T[],
  userId: string,
  only?: ScheduleRole,
): (T & { role: ScheduleRole })[] {
  return appointments
    .flatMap((appointment) => {
      const role: ScheduleRole | null =
        appointment.clientUserId === userId ? 'client' : appointment.barberUserId === userId ? 'barber' : null
      return role && (!only || only === role) ? [{ ...appointment, role }] : []
    })
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}
