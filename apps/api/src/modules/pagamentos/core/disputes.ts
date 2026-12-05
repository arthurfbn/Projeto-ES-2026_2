import { fail, ok, type Result } from '../../../shared/result'
import type { ChargeStatus } from './charges'

/**
 * Contestação (spec 004, R12; CONTEXT "Contestação"; ADR-0012): o cliente declara ter pago no local
 * uma cobrança em aberto. `aberta` → `aceita` (pagamento registrado, cobrança quitada) ou `recusada`,
 * decidida por um gerente da barbearia. No máximo uma aberta por cobrança (índice no banco).
 */

export type DisputeStatus = 'open' | 'accepted' | 'rejected'

/** Tamanho máximo do comentário do cliente (decisão de 05/12; anexo de comprovante fica de fora). */
export const DISPUTE_NOTE_MAX_LENGTH = 300

/** R12: só o cliente da cobrança, e só enquanto ela está em aberto. */
export function planDisputeOpening(input: {
  charge: { clientUserId: string; status: ChargeStatus }
  userId: string
  note: string | null
}): Result<{ note: string | null }, 'CHARGE_NOT_FOUND' | 'ALREADY_SETTLED' | 'INVALID_NOTE'> {
  if (input.charge.clientUserId !== input.userId) return fail('CHARGE_NOT_FOUND')
  if (input.charge.status !== 'open') return fail('ALREADY_SETTLED')
  const note = input.note?.trim() || null
  if (note && note.length > DISPUTE_NOTE_MAX_LENGTH) return fail('INVALID_NOTE')
  return ok({ note })
}

/** R12: um gerente da barbearia decide a contestação aberta; para os demais, ela "não existe". */
export function planDisputeDecision(input: {
  dispute: { status: DisputeStatus }
  isManager: boolean
}): Result<void, 'DISPUTE_NOT_FOUND' | 'ALREADY_DECIDED'> {
  if (!input.isManager) return fail('DISPUTE_NOT_FOUND')
  if (input.dispute.status !== 'open') return fail('ALREADY_DECIDED')
  return ok(undefined)
}
