import { fail, ok, type Result } from '../../../shared/result'
import type { ChargeStatus } from './charges'

/**
 * Bloqueio (spec 004, R10, R11; CONTEXT "Bloqueio"; ADR-0012): decisão manual do barbeiro (para si)
 * ou do gerente (para a barbearia) de impedir um cliente de agendar com eles. Só nasce de uma
 * cobrança em aberto e **não cai** com a quitação: sai só com o desbloqueio.
 */

export type BlockScope = 'barbershop' | 'barber'

/**
 * R10: a partir de uma cobrança em aberto da barbearia. O gerente bloqueia para a barbearia; o
 * barbeiro do atendimento da cobrança, só para ele. Para os demais, a cobrança "não existe".
 */
export function planBlock(input: {
  charge: { status: ChargeStatus; barberUserId: string }
  scope: BlockScope
  isManager: boolean
  userId: string
}): Result<{ scope: BlockScope; barberUserId: string | null }, 'CHARGE_NOT_FOUND' | 'NO_OPEN_CHARGE' | 'NOT_ALLOWED'> {
  const isAppointmentBarber = input.charge.barberUserId === input.userId
  if (!input.isManager && !isAppointmentBarber) return fail('CHARGE_NOT_FOUND')
  if (input.charge.status !== 'open') return fail('NO_OPEN_CHARGE')
  if (input.scope === 'barbershop') return input.isManager ? ok({ scope: 'barbershop', barberUserId: null }) : fail('NOT_ALLOWED')
  return isAppointmentBarber ? ok({ scope: 'barber', barberUserId: input.userId }) : fail('NOT_ALLOWED')
}

/** R10: o gerente desbloqueia qualquer bloqueio da barbearia; o barbeiro, só o que é dele. */
export function planUnblock(input: {
  block: { scope: BlockScope; barberUserId: string | null }
  isManager: boolean
  userId: string
}): Result<void, 'BLOCK_NOT_FOUND'> {
  if (input.isManager) return ok(undefined)
  return input.block.scope === 'barber' && input.block.barberUserId === input.userId ? ok(undefined) : fail('BLOCK_NOT_FOUND')
}
