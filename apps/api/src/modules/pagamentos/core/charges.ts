import { fail, ok, type Result } from '../../../shared/result'

/**
 * Quitação da cobrança em aberto (spec 004, R9; ADR-0012), online (pelo provedor) ou no local. A
 * restrição de agendar com cobrança em aberto (R8) é da agenda (`agenda/core/debt.ts`).
 */

export type ChargeStatus = 'open' | 'settled'

/** R9, online: só o próprio cliente paga a própria cobrança, e só se ainda aberta. */
export function planChargeCheckout(input: {
  charge: { clientUserId: string; status: ChargeStatus }
  userId: string
}): Result<void, 'CHARGE_NOT_FOUND' | 'ALREADY_SETTLED'> {
  if (input.charge.clientUserId !== input.userId) return fail('CHARGE_NOT_FOUND')
  if (input.charge.status !== 'open') return fail('ALREADY_SETTLED')
  return ok(undefined)
}

/**
 * R9, no local: registrada pelo barbeiro do agendamento ou por um gerente da barbearia (como o
 * pagamento no local, R14 da spec 003). Para os demais, a cobrança "não existe".
 */
export function planOnSiteChargeSettlement(input: {
  charge: { status: ChargeStatus }
  isAppointmentBarber: boolean
  isManager: boolean
}): Result<void, 'CHARGE_NOT_FOUND' | 'ALREADY_SETTLED'> {
  if (!input.isAppointmentBarber && !input.isManager) return fail('CHARGE_NOT_FOUND')
  if (input.charge.status !== 'open') return fail('ALREADY_SETTLED')
  return ok(undefined)
}
