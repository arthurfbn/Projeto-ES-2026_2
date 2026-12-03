import { fail, ok, type Result } from '../../../shared/result'

/**
 * Ativação de uma regra do catálogo para um barbeiro (spec 003, R18a, R19; ADR-0025). Datas são do
 * calendário de São Paulo (AAAA-MM-DD, inclusivas; fim null = sem fim) e comparam como texto.
 * Ativações podem se sobrepor: quem decide qual vale num atendimento é a precedência (abaixo).
 */

export type Activation = {
  id: string
  /** null = regra geral (todos os serviços). */
  serviceId: string | null
  startsOn: string
  endsOn: string | null
  /** #82: dias da semana da regra (0 = domingo … 6 = sábado); vazio = todos os dias. */
  weekdays: readonly number[]
  /** Desempata duas ativações do mesmo escopo que começam no mesmo dia. */
  createdAt: Date
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Datas de calendário: a conta em UTC não sofre com horário de verão. */
function addDays(date: string, days: number): string {
  const instant = new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS
  return new Date(instant).toISOString().slice(0, 10)
}

/**
 * R18a: a ativação começa hoje ou depois (o que já foi lançado não é recalculado) e termina no
 * último dia do período — início + duração − 1 —, ou nunca, se a regra é sem fim.
 */
export function planActivation(input: {
  durationDays: number | null
  startsOn: string
  today: string
}): Result<{ startsOn: string; endsOn: string | null }, 'START_IN_PAST'> {
  if (input.startsOn < input.today) return fail('START_IN_PAST')
  const endsOn = input.durationDays === null ? null : addDays(input.startsOn, input.durationDays - 1)
  return ok({ startsOn: input.startsOn, endsOn })
}

export type ActivationStatus = 'scheduled' | 'active' | 'ended'

export function activationStatus(activation: Pick<Activation, 'startsOn' | 'endsOn'>, today: string): ActivationStatus {
  if (activation.startsOn > today) return 'scheduled'
  if (activation.endsOn !== null && activation.endsOn < today) return 'ended'
  return 'active'
}

/** Dia da semana de uma data de calendário (a conta em UTC não depende do fuso). */
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

const coversDate = (activation: Activation, date: string) =>
  activation.startsOn <= date &&
  (activation.endsOn === null || activation.endsOn >= date) &&
  (activation.weekdays.length === 0 || activation.weekdays.includes(weekdayOf(date)))

/**
 * R19 (ADR-0025): qual ativação vale para um atendimento. Nesta ordem: só as que cobrem a data e o seu
 * dia da semana (#82); a do
 * **escopo do serviço** antes da **geral**; no mesmo escopo, a que **começou por último** (empate no
 * início: a criada por último). Nenhuma = lançamento "sem regra".
 */
export function effectiveActivationAt<T extends Activation>(input: {
  activations: readonly T[]
  date: string
  serviceId: string
}): T | null {
  const covering = input.activations.filter((activation) => coversDate(activation, input.date))
  const ofService = covering.filter((activation) => activation.serviceId === input.serviceId)
  const candidates = ofService.length > 0 ? ofService : covering.filter((activation) => activation.serviceId === null)

  return candidates.reduce<T | null>((best, candidate) => {
    if (!best) return candidate
    if (candidate.startsOn !== best.startsOn) return candidate.startsOn > best.startsOn ? candidate : best
    return candidate.createdAt.getTime() > best.createdAt.getTime() ? candidate : best
  }, null)
}

/** Encerrar antes do previsto: o novo fim é hoje ou depois, não antes do início, e só encurta. */
export function planActivationEnd(input: {
  activation: Activation
  endsOn: string
  today: string
}): Result<{ endsOn: string }, 'ALREADY_ENDED' | 'END_IN_PAST' | 'INVALID_VALIDITY' | 'CANNOT_EXTEND'> {
  const { activation, endsOn, today } = input
  if (activationStatus(activation, today) === 'ended') return fail('ALREADY_ENDED')
  if (endsOn < today) return fail('END_IN_PAST')
  if (endsOn < activation.startsOn) return fail('INVALID_VALIDITY')
  if (activation.endsOn !== null && endsOn > activation.endsOn) return fail('CANNOT_EXTEND')
  return ok({ endsOn })
}

const saoPauloDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Data do calendário de São Paulo (AAAA-MM-DD) de um instante. */
export function saoPauloDate(instant: Date): string {
  return saoPauloDay.format(instant)
}
