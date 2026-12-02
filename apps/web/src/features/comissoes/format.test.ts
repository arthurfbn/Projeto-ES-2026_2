import { describe, expect, it } from 'vitest'
import { describeTerms, describeValidity, formatPercentBp, parsePercentToBp } from './format'

describe('percentual em pontos-base', () => {
  it('formata com até duas casas', () => {
    expect(formatPercentBp(4000)).toBe('40%')
    expect(formatPercentBp(4250)).toBe('42,5%')
    expect(formatPercentBp(3333)).toBe('33,33%')
  })

  it('lê o que a pessoa digitou', () => {
    expect(parsePercentToBp('40')).toBe(4000)
    expect(parsePercentToBp('42,5')).toBe(4250)
    expect(parsePercentToBp('33.33%')).toBe(3333)
    expect(Number.isNaN(parsePercentToBp('33,333'))).toBe(true)
    expect(Number.isNaN(parsePercentToBp('abc'))).toBe(true)
    expect(Number.isNaN(parsePercentToBp(''))).toBe(true)
  })
})

describe('descrição da regra', () => {
  it('cada tipo em português', () => {
    expect(describeTerms({ kind: 'percentage', percentageBp: 4000 })).toBe('40% do preço')
    expect(describeTerms({ kind: 'fixed', fixedCents: 1500 })).toMatch(/^R\$\s15,00 por atendimento$/)
    expect(
      describeTerms({
        kind: 'tiered',
        tiers: [
          { upToCents: 300000, percentageBp: 4000 },
          { upToCents: null, percentageBp: 5000 },
        ],
      }),
    ).toMatch(/^Escalonada no faturamento do mês: até R\$\s3\.000,00 → 40%; acima → 50%$/)
  })

  it('vigência', () => {
    expect(describeValidity({ validFrom: '2026-12-01', validUntil: null })).toBe('Desde 01/12/2026')
    expect(describeValidity({ validFrom: '2026-12-01', validUntil: '2026-12-31' })).toBe('01/12/2026 a 31/12/2026')
  })
})
