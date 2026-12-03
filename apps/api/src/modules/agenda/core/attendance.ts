import { fail, ok, type Result } from '../../../shared/result'
import type { AppointmentStatus, PaymentMethod } from './booking'

/**
 * Atendimento (spec 003, R13, R14; ADR-0013): o barbeiro do agendamento ou o gerente inicia,
 * conclui ou marca não comparecimento. O cliente não muda o estado nesta semana.
 */

export type OnSiteMethod = 'cash' | 'card' | 'pix'

const START_LEAD_MS = 15 * 60_000

type Scheduled = { status: AppointmentStatus; startsAt: Date; now: Date }

/** R13: iniciar só a partir de confirmado e de 15 minutos antes do início. Pendente não é iniciado. */
export function planStart(input: Scheduled): Result<'in_progress', 'INVALID_STATUS' | 'TOO_EARLY_TO_START'> {
  if (input.status !== 'confirmed') return fail('INVALID_STATUS')
  if (input.now.getTime() < input.startsAt.getTime() - START_LEAD_MS) return fail('TOO_EARLY_TO_START')
  return ok('in_progress')
}

/** R13: não compareceu só a partir de confirmado e a partir do horário de início. */
export function planNoShow(input: Scheduled): Result<'no_show', 'INVALID_STATUS' | 'TOO_EARLY_FOR_NO_SHOW'> {
  if (input.status !== 'confirmed') return fail('INVALID_STATUS')
  if (input.now.getTime() < input.startsAt.getTime()) return fail('TOO_EARLY_FOR_NO_SHOW')
  return ok('no_show')
}

export type OnSitePayment = { method: OnSiteMethod; amountCents: number; tipCents: number }

/**
 * R13, R14: concluir só em atendimento. Pago no local, conclui registrando o pagamento: a forma
 * (dinheiro, cartão ou Pix), o valor = preço congelado (sem desconto) e a gorjeta opcional (ADR-0023).
 * Pago online, o pagamento já existe e nada é registrado aqui.
 */
export function planCompletion(input: {
  status: AppointmentStatus
  paymentMethod: PaymentMethod
  priceCents: number
  onSite: { method?: OnSiteMethod; tipCents?: number }
}): Result<
  { status: 'completed'; payment: OnSitePayment | null },
  'INVALID_STATUS' | 'PAYMENT_METHOD_REQUIRED' | 'INVALID_TIP'
> {
  if (input.status !== 'in_progress') return fail('INVALID_STATUS')
  if (input.paymentMethod === 'online') return ok({ status: 'completed', payment: null })

  const { method, tipCents = 0 } = input.onSite
  if (!method) return fail('PAYMENT_METHOD_REQUIRED')
  if (!Number.isInteger(tipCents) || tipCents < 0) return fail('INVALID_TIP')
  return ok({ status: 'completed', payment: { method, amountCents: input.priceCents, tipCents } })
}
