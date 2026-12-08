import { effectiveActivationAt, type Activation } from './activation'
import type { RuleTerms } from './catalog-rule'

/**
 * Proposta de comissão (spec 003, R18b, R18c; ADR-0025): ativação que desfavorece o barbeiro só vale
 * com o aceite dele; sem resposta até o dia do início, cai. Favorável vale direto, com aviso.
 */

/** automatic: valeu direto (favorável, primeira, diária); pending/accepted/declined: proposta. */
export type Acceptance = 'automatic' | 'pending' | 'accepted' | 'declined'

/** Só ativação automática ou aceita entra na comissão (precedência, lançamentos, "vale hoje"). */
export const countsForCommission = (acceptance: Acceptance) => acceptance === 'automatic' || acceptance === 'accepted'

/** CA13d: pendente pode ser respondida até o dia do início (inclusive); depois, cai. */
export const proposalOpen = (activation: { acceptance: Acceptance; startsOn: string }, today: string) =>
  activation.acceptance === 'pending' && today <= activation.startsOn

export type ProposalActivation = Activation & { acceptance: Acceptance; terms: RuleTerms }

const DAY_MS = 24 * 60 * 60 * 1000
const nextDay = (date: string) => new Date(new Date(`${date}T00:00:00Z`).getTime() + DAY_MS).toISOString().slice(0, 10)

/** Mesmo tipo e sem escalonada: dá para comparar sem preço; senão, na dúvida, não paga "igual ou mais". */
function paysAtLeast(next: RuleTerms, current: RuleTerms): boolean {
  if (next.kind === 'percentage' && current.kind === 'percentage') return next.percentageBp >= current.percentageBp
  if (next.kind === 'fixed' && current.kind === 'fixed') return next.fixedCents >= current.fixedCents
  return false
}

/**
 * R18b: a ativação nova precisa do aceite do barbeiro se, em algum serviço que ele faz e em algum
 * trecho do período dela, ela passar a valer no lugar de outra e não pagar igual ou mais. Na dúvida
 * (tipos diferentes, escalonada, dias da semana), precisa. Sem comissão valendo no período, vale direto.
 */
export function needsBarberAcceptance(input: {
  candidate: Omit<ProposalActivation, 'id' | 'createdAt' | 'acceptance'>
  current: readonly ProposalActivation[]
  /** Serviços que o barbeiro realiza; vazio = compara só as regras gerais. */
  serviceIds: readonly string[]
}): boolean {
  const { candidate } = input
  const inPeriod = (date: string) => date >= candidate.startsOn && (candidate.endsOn === null || date <= candidate.endsOn)
  const counting = input.current.filter(
    (activation) =>
      countsForCommission(activation.acceptance) &&
      (activation.endsOn === null || activation.endsOn >= candidate.startsOn) &&
      (candidate.endsOn === null || activation.startsOn <= candidate.endsOn),
  )
  if (counting.length === 0) return false

  // Mais nova que todas: no empate de início, a precedência fica com ela (ADR-0025).
  const next: ProposalActivation = { ...candidate, id: 'candidate', createdAt: new Date(8.64e15), acceptance: 'automatic' }
  const dates = [
    candidate.startsOn,
    ...counting.flatMap((activation) => [activation.startsOn, ...(activation.endsOn ? [nextDay(activation.endsOn)] : [])]),
  ].filter(inPeriod)
  const services = candidate.serviceId ? [candidate.serviceId] : input.serviceIds.length > 0 ? input.serviceIds : ['']

  // A precedência filtra pelo dia da semana da data; com dias da semana em jogo, a resposta é "na dúvida".
  const ignoreWeekdays = <T extends ProposalActivation>(activation: T) => ({ ...activation, weekdays: [] as number[] })
  const plain = counting.map(ignoreWeekdays)
  const withNext = [...plain, ignoreWeekdays(next)]

  return dates.some((date) =>
    services.some((serviceId) => {
      if (effectiveActivationAt({ activations: withNext, date, serviceId })?.id !== next.id) return false
      const replaced = effectiveActivationAt({ activations: plain, date, serviceId })
      if (!replaced) return false
      const original = counting.find((activation) => activation.id === replaced.id)
      if (candidate.weekdays.length > 0 || (original?.weekdays.length ?? 0) > 0) return true
      return !paysAtLeast(candidate.terms, replaced.terms)
    }),
  )
}
