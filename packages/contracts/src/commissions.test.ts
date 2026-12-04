import { describe, expect, it } from 'vitest'
import {
  activateCommissionRuleRequestSchema,
  commissionEntriesQuerySchema,
  commissionTermsSchema,
  createCommissionRuleRequestSchema,
} from './commissions'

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

describe('createCommissionRuleRequestSchema (R18; catálogo)', () => {
  const valid = { name: 'Padrão 40%', kind: 'percentage', percentageBp: 4000 }

  it('regra geral sem fim: serviço e duração assumem null, e vale todos os dias', () => {
    expect(createCommissionRuleRequestSchema.parse(valid)).toEqual({
      name: 'Padrão 40%',
      kind: 'percentage',
      percentageBp: 4000,
      serviceId: null,
      durationDays: null,
      weekdays: [],
    })
  })

  it('#82: dias da semana de 0 (domingo) a 6 (sábado)', () => {
    expect(createCommissionRuleRequestSchema.parse({ ...valid, weekdays: [2] }).weekdays).toEqual([2])
  })

  it('regra de período guarda a duração em dias', () => {
    expect(createCommissionRuleRequestSchema.parse({ ...valid, durationDays: 31 }).durationDays).toBe(31)
  })

  it.each([
    ['nome vazio', { name: '  ' }],
    ['duração zero', { durationDays: 0 }],
    ['duração fracionada', { durationDays: 1.5 }],
    ['dia da semana 7', { weekdays: [7] }],
    ['dia da semana fracionado', { weekdays: [1.5] }],
    ['campo de outro tipo', { kind: 'fixed', fixedCents: 100, percentageBp: 10 }],
    ['campo desconhecido', { hack: 1 }],
  ])('recusa %s', (_caso, change) => {
    expect(createCommissionRuleRequestSchema.safeParse({ ...valid, ...change }).success).toBe(false)
  })
})

describe('activateCommissionRuleRequestSchema (R18a)', () => {
  const membershipIds = ['3e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b', '4f0a1b2c-3d4e-4f5a-8b6c-7d8e9f0a1b2c']

  it('ativa para um ou vários barbeiros, a partir de uma data', () => {
    expect(activateCommissionRuleRequestSchema.parse({ membershipIds, startsOn: '2026-12-01' })).toEqual({
      membershipIds,
      startsOn: '2026-12-01',
    })
  })

  it('recusa lista vazia e data inválida', () => {
    expect(activateCommissionRuleRequestSchema.safeParse({ membershipIds: [], startsOn: '2026-12-01' }).success).toBe(false)
    expect(activateCommissionRuleRequestSchema.safeParse({ membershipIds, startsOn: 'amanhã' }).success).toBe(false)
  })
})

describe('commissionEntriesQuerySchema (R21)', () => {
  it('mês opcional no formato AAAA-MM', () => {
    expect(commissionEntriesQuerySchema.parse({})).toEqual({})
    expect(commissionEntriesQuerySchema.parse({ month: '2026-12' })).toEqual({ month: '2026-12' })
    expect(commissionEntriesQuerySchema.safeParse({ month: '2026-13' }).success).toBe(false)
    expect(commissionEntriesQuerySchema.safeParse({ month: '12/2026' }).success).toBe(false)
  })
})
