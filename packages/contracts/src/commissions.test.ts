import { describe, expect, it } from 'vitest'
import { createCommissionRuleRequestSchema, endCommissionRuleRequestSchema } from './commissions'

describe('createCommissionRuleRequestSchema (R18)', () => {
  it('percentual geral: serviço e fim assumem null', () => {
    expect(createCommissionRuleRequestSchema.parse({ kind: 'percentage', percentageBp: 4250, validFrom: '2026-12-01' })).toEqual({
      kind: 'percentage',
      percentageBp: 4250,
      serviceId: null,
      validFrom: '2026-12-01',
      validUntil: null,
    })
  })

  it('recusa percentual acima de 100% ou com mais de duas casas', () => {
    expect(createCommissionRuleRequestSchema.safeParse({ kind: 'percentage', percentageBp: 10001, validFrom: '2026-12-01' }).success).toBe(false)
    expect(createCommissionRuleRequestSchema.safeParse({ kind: 'percentage', percentageBp: 42.5, validFrom: '2026-12-01' }).success).toBe(false)
  })

  it('escalonada exige ao menos uma faixa; campos de outro tipo são recusados', () => {
    expect(createCommissionRuleRequestSchema.safeParse({ kind: 'tiered', tiers: [], validFrom: '2026-12-01' }).success).toBe(false)
    expect(
      createCommissionRuleRequestSchema.safeParse({ kind: 'fixed', fixedCents: 1500, percentageBp: 10, validFrom: '2026-12-01' }).success,
    ).toBe(false)
  })

  it('encerrar exige uma data', () => {
    expect(endCommissionRuleRequestSchema.safeParse({ validUntil: '2026-12-31' }).success).toBe(true)
    expect(endCommissionRuleRequestSchema.safeParse({}).success).toBe(false)
  })
})
