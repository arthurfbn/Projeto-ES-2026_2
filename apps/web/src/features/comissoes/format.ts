import {
  WEEKDAYS,
  type CommissionActivation,
  type CommissionActivationStatus,
  type CommissionRule,
  type CommissionTerms,
  type CommissionAcceptance,
} from '@shavey/contracts'
import { formatIsoDate } from '@/lib/dates'
import { formatCents } from '@/lib/money'

/** Pontos-base → texto da tela: 4000 → "40%", 4250 → "42,5%", 3333 → "33,33%". */
export function formatPercentBp(bp: number): string {
  return `${(bp / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
}

/**
 * O que a pessoa digitou ("40", "42,5", "42.50", "33,33%") → pontos-base. Mais de duas casas, texto
 * ou fora de 0–100 vira NaN, e o contrato aponta o erro no campo.
 */
export function parsePercentToBp(raw: string): number {
  const text = raw.replace('%', '').replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return Number.NaN
  const [whole = '0', fraction = ''] = text.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

/** "40% do preço", "R$ 15,00 por atendimento", "Escalonada: até R$ 3.000,00 → 40%; acima → 50%". */
export function describeTerms(terms: CommissionTerms): string {
  if (terms.kind === 'percentage') return `${formatPercentBp(terms.percentageBp)} do preço`
  if (terms.kind === 'fixed') return `${formatCents(terms.fixedCents)} por atendimento`
  const parts = terms.tiers.map((tier) =>
    tier.upToCents === null
      ? `acima → ${formatPercentBp(tier.percentageBp)}`
      : `até ${formatCents(tier.upToCents)} → ${formatPercentBp(tier.percentageBp)}`,
  )
  return `Escalonada no faturamento do mês: ${parts.join('; ')}`
}

/** "Todos os serviços" ou o nome do serviço. */
export const describeScope = (rule: Pick<CommissionRule, 'service'>) =>
  rule.service ? rule.service.name : 'Todos os serviços'

/** "Sem fim" ou "31 dias". */
export const describeDuration = (rule: Pick<CommissionRule, 'durationDays'>) =>
  rule.durationDays === null ? 'Sem fim' : `${rule.durationDays} ${rule.durationDays === 1 ? 'dia' : 'dias'}`

/** Semana começando na segunda (0 = domingo, como no contrato, fica por último). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const

/** #82: "Todos os dias", "Só terça" ou "Terça e sábado" (a semana começa na segunda). */
export function describeWeekdays(rule: Pick<CommissionRule, 'weekdays'>): string {
  const names = WEEK_ORDER.filter((day) => rule.weekdays.includes(day)).map((day, index) => {
    const name = WEEKDAYS[day]
    return index === 0 ? name : name.toLowerCase()
  })
  if (names.length === 0) return 'Todos os dias'
  if (names.length === 1) return `Só ${names[0]?.toLowerCase()}`
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`
}

/** "Desde 01/12/2026" ou "01/12/2026 a 31/12/2026". */
export function describePeriod(activation: Pick<CommissionActivation, 'startsOn' | 'endsOn'>): string {
  if (activation.endsOn === null) return `Desde ${formatIsoDate(activation.startsOn)}`
  return `${formatIsoDate(activation.startsOn)} a ${formatIsoDate(activation.endsOn)}`
}

/** R18b: só as propostas ganham selo; automática e aceita valem normalmente. */
export const acceptanceLabel: Partial<Record<CommissionAcceptance, string>> = {
  pending: 'Aguardando aceite',
  declined: 'Recusada',
  expired: 'Não aceita a tempo',
}

export const statusLabel: Record<CommissionActivationStatus, string> = {
  scheduled: 'Agendada',
  active: 'Vigente',
  ended: 'Encerrada',
}
