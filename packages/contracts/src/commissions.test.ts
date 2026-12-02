import { describe, expect, it } from 'vitest'
import { commissionTermsSchema } from './commissions'

describe('commissionTermsSchema (R18; ADR-0014)', () => {
  it('percentual com até duas casas, em pontos-base', () => {
    expect(commissionTermsSchema.safeParse({ kind: 'percentage', percentageBp: 4250 }).success).toBe(true)
    expect(commissionTermsSchema.safeParse({ kind: 'percentage', percentageBp: 10001 }).success).toBe(false)
    expect(commissionTermsSchema.safeParse({ kind: 'percentage', percentageBp: 42.5 }).success).toBe(false)
  })

  it('fixa maior que zero', () => {
    expect(commissionTermsSchema.safeParse({ kind: 'fixed', fixedCents: 1500 }).success).toBe(true)
    expect(commissionTermsSchema.safeParse({ kind: 'fixed', fixedCents: 0 }).success).toBe(false)
  })

  it('escalonada: limites crescentes e a última sem limite', () => {
    const ok = [
      { upToCents: 300000, percentageBp: 4000 },
      { upToCents: null, percentageBp: 5000 },
    ]
    expect(commissionTermsSchema.safeParse({ kind: 'tiered', tiers: ok }).success).toBe(true)
    expect(commissionTermsSchema.safeParse({ kind: 'tiered', tiers: [] }).success).toBe(false)
    expect(commissionTermsSchema.safeParse({ kind: 'tiered', tiers: [{ upToCents: 300000, percentageBp: 4000 }] }).success).toBe(false)
    expect(
      commissionTermsSchema.safeParse({
        kind: 'tiered',
        tiers: [
          { upToCents: 300000, percentageBp: 4000 },
          { upToCents: 200000, percentageBp: 4500 },
          { upToCents: null, percentageBp: 5000 },
        ],
      }).success,
    ).toBe(false)
  })

  it('recusa campos de outro tipo', () => {
    expect(commissionTermsSchema.safeParse({ kind: 'fixed', fixedCents: 1500, percentageBp: 10 }).success).toBe(false)
  })
})
