/** Faixa de comissão escalonada: até `upToCents` (null = sem limite), com o percentual em pontos-base. */
export type Tier = { upToCents: number | null; percentageBp: number }

/** 100% = 10.000 pontos-base: percentual com até duas casas, sempre inteiro. */
export const FULL_PERCENTAGE_BP = 10_000

/** Centavos × pontos-base ÷ 10.000, arredondado ao centavo mais próximo (meio para cima). Só valores ≥ 0. */
function roundBasisPoints(centsTimesBp: number): number {
  return Math.floor((centsTimesBp + FULL_PERCENTAGE_BP / 2) / FULL_PERCENTAGE_BP)
}

/** Percentual de um valor em centavos, arredondado ao centavo (decisão de 01/12). */
export function percentageOf(amountCents: number, percentageBp: number): number {
  return roundBasisPoints(amountCents * percentageBp)
}

/**
 * ADR-0014: comissão escalonada **marginal** e **incremental**. O atendimento ocupa o trecho
 * [monthToDate, monthToDate + amount) do faturamento do mês; cada parte desse trecho recebe o
 * percentual da faixa em que cai. Arredonda uma vez, ao centavo, no total do atendimento.
 */
export function tieredCommission(input: { tiers: readonly Tier[]; monthToDateCents: number; amountCents: number }): number {
  const start = input.monthToDateCents
  const end = start + input.amountCents
  let lowerBound = 0
  let centsTimesBp = 0

  for (const tier of input.tiers) {
    const upperBound = tier.upToCents ?? Number.POSITIVE_INFINITY
    const overlap = Math.min(end, upperBound) - Math.max(start, lowerBound)
    if (overlap > 0) centsTimesBp += overlap * tier.percentageBp
    if (upperBound >= end) break
    lowerBound = upperBound
  }
  return roundBasisPoints(centsTimesBp)
}
