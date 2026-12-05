import { describe, expect, it } from 'vitest'
import { percentageOf, tieredCommission } from './tiered-commission'

const tiers = [
  { upToCents: 300000, percentageBp: 4000 },
  { upToCents: null, percentageBp: 5000 },
]

describe('tieredCommission (ADR-0014: marginal e incremental)', () => {
  it('CA15: acumulado R$ 2.900 + atendimento R$ 200 cruza a faixa: 0,40 × 100 + 0,50 × 100 = R$ 90', () => {
    expect(tieredCommission({ tiers, monthToDateCents: 290000, amountCents: 20000 })).toBe(9000)
  })

  it('inteiro numa faixa só', () => {
    expect(tieredCommission({ tiers, monthToDateCents: 0, amountCents: 5000 })).toBe(2000)
    expect(tieredCommission({ tiers, monthToDateCents: 400000, amountCents: 5000 })).toBe(2500)
  })

  it('exatamente no limite: o valor até o limite fica na faixa de baixo', () => {
    expect(tieredCommission({ tiers, monthToDateCents: 295000, amountCents: 5000 })).toBe(2000)
    expect(tieredCommission({ tiers, monthToDateCents: 300000, amountCents: 5000 })).toBe(2500)
  })

  it('cruza várias faixas num atendimento só', () => {
    const three = [
      { upToCents: 10000, percentageBp: 1000 },
      { upToCents: 20000, percentageBp: 2000 },
      { upToCents: null, percentageBp: 3000 },
    ]
    // 5.000 a 10% + 10.000 a 20% + 5.000 a 30% = 500 + 2.000 + 1.500
    expect(tieredCommission({ tiers: three, monthToDateCents: 5000, amountCents: 20000 })).toBe(4000)
  })

  it('a soma dos lançamentos do mês é a comissão marginal do mês inteiro', () => {
    const byAppointment =
      tieredCommission({ tiers, monthToDateCents: 0, amountCents: 250000 }) +
      tieredCommission({ tiers, monthToDateCents: 250000, amountCents: 100000 })
    const wholeMonth = tieredCommission({ tiers, monthToDateCents: 0, amountCents: 350000 })

    expect(byAppointment).toBe(wholeMonth)
    expect(wholeMonth).toBe(145000)
  })
})

describe('percentageOf (decisão de 01/12: até duas casas, arredondado ao centavo, meio para cima)', () => {
  it('arredonda ao centavo mais próximo', () => {
    expect(percentageOf(4500, 3333)).toBe(1500) // 1.499,85 → 1.500
    expect(percentageOf(4500, 4000)).toBe(1800)
    expect(percentageOf(5, 5000)).toBe(3) // 2,5 → 3 (meio para cima)
    expect(percentageOf(5, 4999)).toBe(2) // 2,4995 → 2
  })
})
