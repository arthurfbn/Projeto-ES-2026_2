import { fail, ok, type Result } from '../../../shared/result'
import type { AppointmentStatus } from './booking'

/**
 * Cancelamento (spec 004, R1, R2; ADR-0012). Política de cancelamento como função pura, coberta
 * por testes de tabela de cada faixa e cada limite.
 */

export type CancellationActor = 'client' | 'barber' | 'manager' | 'system'

const HOUR_MS = 60 * 60_000
const FULL_NOTICE_MS = 24 * HOUR_MS

/**
 * R2: percentual que o cliente recupera.
 * - Barbeiro, gerente ou sistema (expiração do pagamento online): 100%.
 * - Cliente com ≥ 24h de antecedência: 100%.
 * - Cliente, agendado com ≥ 24h de antecedência: (12h, 24h) → 75%; (6h, 12h] → 50%; (1h, 6h] → 25%;
 *   ≤ 1h → 0%. "≥ 24h" e "≤ 1h" inclusivos; as demais faixas fechadas no limite superior.
 * - Cliente, agendado com < 24h de antecedência: mais de 1h antes → 100%; ≤ 1h → 0%.
 * `bookedAt` é quando o agendamento foi feito (ou remarcado pela última vez, R3).
 */
export function refundablePercentage(input: {
  startsAt: Date
  bookedAt: Date
  cancelledAt: Date
  cancelledBy: CancellationActor
}): number {
  if (input.cancelledBy !== 'client') return 100

  const noticeMs = input.startsAt.getTime() - input.cancelledAt.getTime()
  if (noticeMs >= FULL_NOTICE_MS) return 100
  if (noticeMs <= HOUR_MS) return 0

  const bookedWithFullNotice = input.startsAt.getTime() - input.bookedAt.getTime() >= FULL_NOTICE_MS
  if (!bookedWithFullNotice) return 100
  if (noticeMs > 12 * HOUR_MS) return 75
  if (noticeMs > 6 * HOUR_MS) return 50
  return 25
}

export type CancellationPlan = {
  refundablePercentage: number
  /** Parte do preço congelado que o cliente recupera (arredondada para baixo em centavos). */
  refundableCents: number
  /** Parte que fica com o barbeiro/barbearia: retida do pagamento ou cobrança em aberto (#64). */
  retainedCents: number
}

/**
 * R1: só pendente ou confirmado, e só antes do horário (depois dele, o caminho é concluir ou marcar
 * não compareceu). Devolve o percentual e os valores pela política. Pendente (online ainda não pago)
 * nunca foi confirmado: recupera 100% e não gera cobrança.
 */
export function planCancellation(input: {
  status: AppointmentStatus
  startsAt: Date
  bookedAt: Date
  now: Date
  cancelledBy: CancellationActor
  priceCents: number
}): Result<CancellationPlan, 'INVALID_STATUS' | 'ALREADY_STARTED'> {
  if (input.status !== 'pending' && input.status !== 'confirmed') return fail('INVALID_STATUS')
  if (input.now.getTime() >= input.startsAt.getTime()) return fail('ALREADY_STARTED')

  const percentage = input.status === 'pending' ? 100 : refundablePercentage({ ...input, cancelledAt: input.now })
  const refundableCents = Math.floor((input.priceCents * percentage) / 100)
  return ok({ refundablePercentage: percentage, refundableCents, retainedCents: input.priceCents - refundableCents })
}
