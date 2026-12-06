import { fail, ok, type Result } from '../../../shared/result'

/**
 * Fechamento de agenda (spec 004, R13; ADR-0019): período em que o barbeiro deixa de atender.
 * Pode ter começado (fechar "o resto de hoje"), mas não pode ter terminado.
 */

export type Period = { startsAt: Date; endsAt: Date }

export function planClosure(input: Period & { now: Date }): Result<Period, 'INVALID_PERIOD' | 'PERIOD_IN_PAST'> {
  if (input.endsAt.getTime() <= input.startsAt.getTime()) return fail('INVALID_PERIOD')
  if (input.endsAt.getTime() <= input.now.getTime()) return fail('PERIOD_IN_PAST')
  return ok({ startsAt: input.startsAt, endsAt: input.endsAt })
}

/** O agendamento cai no fechamento se os intervalos [início, fim) se cruzam. */
export function closesOver(closure: Period, appointment: Period): boolean {
  return appointment.startsAt < closure.endsAt && closure.startsAt < appointment.endsAt
}
