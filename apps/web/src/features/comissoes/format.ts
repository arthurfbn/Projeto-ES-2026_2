import type { CommissionRule, CommissionRuleStatus, CommissionTerms } from '@shavey/contracts'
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

/** "Desde 01/12/2026" ou "01/12/2026 a 31/12/2026". */
export function describeValidity(rule: Pick<CommissionRule, 'validFrom' | 'validUntil'>): string {
  if (rule.validUntil === null) return `Desde ${formatIsoDate(rule.validFrom)}`
  return `${formatIsoDate(rule.validFrom)} a ${formatIsoDate(rule.validUntil)}`
}

export const statusLabel: Record<CommissionRuleStatus, string> = {
  scheduled: 'Agendada',
  active: 'Vigente',
  ended: 'Encerrada',
}
