import { fail, ok, type Result } from '../../../shared/result'
import { planClosure } from '../core/closure'
import { cancelAppointment } from './cancellation'
import type { AgendaPorts, ClosureRecord } from './ports'

type NotABarber = 'MEMBERSHIP_NOT_FOUND'

/**
 * Spec 004, R13: o barbeiro fecha a agenda num período, numa barbearia em que tem vínculo ativo ou
 * em todas (`barbershopId` ausente). Os agendamentos do período são cancelados **pelo barbeiro**
 * (100%, com aviso aos gerentes), reaproveitando o cancelamento da #62. Propostas de remarcação do
 * barbeiro para dentro do período caem (R15): aceitas, levariam o agendamento para a agenda fechada.
 */
export async function closeSchedule(
  ports: AgendaPorts,
  input: { userId: string; barbershopId?: string; startsAt: Date; endsAt: Date },
): Promise<Result<{ closure: ClosureRecord; cancelledCount: number }, NotABarber | 'INVALID_PERIOD' | 'PERIOD_IN_PAST'>> {
  const period = planClosure({ ...input, now: ports.clock.now() })
  if (!period.ok) return period

  const barbershops = await ports.catalog.activeBarbershopIds(input.userId)
  if (barbershops.length === 0) return fail('MEMBERSHIP_NOT_FOUND')
  if (input.barbershopId && !barbershops.includes(input.barbershopId)) return fail('MEMBERSHIP_NOT_FOUND')

  const closure = await ports.closures.create({ userId: input.userId, barbershopId: input.barbershopId ?? null, ...period.value })
  const scope = {
    barberUserId: input.userId,
    barbershopIds: input.barbershopId ? [input.barbershopId] : barbershops,
    from: period.value.startsAt,
    to: period.value.endsAt,
  }
  await ports.appointments.clearProposalsWithin(scope)
  const affected = await ports.appointments.listCancellableForBarber(scope)

  let cancelledCount = 0
  for (const appointmentId of affected) {
    const cancelled = await cancelAppointment(ports, { appointmentId, userId: input.userId })
    if (cancelled.ok) cancelledCount++
  }
  return ok({ closure, cancelledCount })
}

/** Fechamentos do barbeiro que ainda não terminaram. */
export function listClosures(ports: AgendaPorts, userId: string): Promise<ClosureRecord[]> {
  return ports.closures.listForBarber({ userId, now: ports.clock.now() })
}

/** Reabre o período (os agendamentos cancelados continuam cancelados). */
export async function removeClosure(
  ports: AgendaPorts,
  input: { closureId: string; userId: string },
): Promise<Result<void, 'CLOSURE_NOT_FOUND'>> {
  return (await ports.closures.remove(input)) ? ok(undefined) : fail('CLOSURE_NOT_FOUND')
}
