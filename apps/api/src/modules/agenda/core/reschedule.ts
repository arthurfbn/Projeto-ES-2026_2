import { fail, ok, type Result } from '../../../shared/result'
import type { AppointmentStatus } from './booking'

/**
 * Remarcação (spec 004, R14–R16; ADR-0019). Troca só o horário: serviço, barbeiro, preço congelado
 * e pagamento continuam. `freeStarts` são os horários livres do barbeiro no dia (R5–R7), já sem
 * contar o próprio agendamento.
 */

type Period = { startsAt: Date; endsAt: Date }
type Scheduled = { status: AppointmentStatus; startsAt: Date; durationMinutes: number; now: Date }
type Target = { newStart: Date; freeStarts: Date[] }

const MINUTE_MS = 60_000
const CLIENT_NOTICE_MS = 60 * MINUTE_MS

const isOpen = (status: AppointmentStatus) => status === 'pending' || status === 'confirmed'

function target(input: Scheduled & Target): Result<Period, 'SAME_SLOT' | 'SLOT_NOT_AVAILABLE'> {
  if (input.newStart.getTime() === input.startsAt.getTime()) return fail('SAME_SLOT')
  if (!input.freeStarts.some((slot) => slot.getTime() === input.newStart.getTime())) return fail('SLOT_NOT_AVAILABLE')
  return ok({ startsAt: input.newStart, endsAt: new Date(input.newStart.getTime() + input.durationMinutes * MINUTE_MS) })
}

/** R14: o cliente remarca sozinho até 1h antes do horário, para outro horário livre. */
export function planClientReschedule(
  input: Scheduled & Target,
): Result<Period, 'INVALID_STATUS' | 'TOO_LATE_TO_RESCHEDULE' | 'SAME_SLOT' | 'SLOT_NOT_AVAILABLE'> {
  if (!isOpen(input.status)) return fail('INVALID_STATUS')
  if (input.startsAt.getTime() - input.now.getTime() < CLIENT_NOTICE_MS) return fail('TOO_LATE_TO_RESCHEDULE')
  return target(input)
}

/** R15: o barbeiro propõe um horário livre, antes do horário original; os dois ficam reservados. */
export function planProposal(
  input: Scheduled & Target,
): Result<Period, 'INVALID_STATUS' | 'ORIGINAL_TIME_PASSED' | 'SAME_SLOT' | 'SLOT_NOT_AVAILABLE'> {
  if (!isOpen(input.status)) return fail('INVALID_STATUS')
  if (input.now.getTime() >= input.startsAt.getTime()) return fail('ORIGINAL_TIME_PASSED')
  return target(input)
}

/**
 * R15: sem resposta, a proposta cai no que vier primeiro, o horário original ou o proposto (uma
 * proposta para antes do original não pode ser aceita depois de o horário dela passar).
 */
export function proposalExpired(input: { startsAt: Date; proposal: Period | null; now: Date }): boolean {
  const deadline = Math.min(input.startsAt.getTime(), input.proposal?.startsAt.getTime() ?? Infinity)
  return input.now.getTime() >= deadline
}

/** R15: o cliente aceita (passa para o horário proposto) ou recusa (fica no original). */
export function planProposalAnswer(
  input: Scheduled & { proposal: Period | null; accept: boolean },
): Result<Period & { accepted: boolean }, 'INVALID_STATUS' | 'NO_PENDING_PROPOSAL'> {
  if (!isOpen(input.status)) return fail('INVALID_STATUS')
  if (!input.proposal || proposalExpired(input)) return fail('NO_PENDING_PROPOSAL')
  if (!input.accept) {
    return ok({ accepted: false, startsAt: input.startsAt, endsAt: new Date(input.startsAt.getTime() + input.durationMinutes * MINUTE_MS) })
  }
  return ok({ accepted: true, ...input.proposal })
}
