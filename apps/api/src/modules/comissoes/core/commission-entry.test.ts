import { describe, expect, it } from 'vitest'
import type { Activation } from './activation'
import type { RuleTerms } from './catalog-rule'
import { monthBounds, monthOf, planCommissionEntry } from './commission-entry'

const corte = '11111111-1111-4111-8111-111111111111'
const barba = '22222222-2222-4222-8222-222222222222'

type WithRule = Activation & { rule: { id: string; terms: RuleTerms } }

const activation = (id: string, terms: RuleTerms, overrides: Partial<Activation> = {}): WithRule => ({
  id,
  serviceId: null,
  startsOn: '2026-12-01',
  endsOn: null,
  weekdays: [],
  createdAt: new Date('2026-12-01T10:00:00-03:00'),
  rule: { id: `regra-${id}`, terms },
  ...overrides,
})

const percent = (percentageBp: number): RuleTerms => ({ kind: 'percentage', percentageBp })
const noMonth = { allServicesCents: 0, serviceCents: 0 }

describe('planCommissionEntry (R19, R20; ADR-0014, ADR-0025)', () => {
  it('CA14: a regra do Corte (fixa R$ 15) vale no Corte; a geral (40%) na Barba', () => {
    const activations = [
      activation('geral', percent(4000)),
      activation('corte', { kind: 'fixed', fixedCents: 1500 }, { serviceId: corte }),
    ]

    expect(
      planCommissionEntry({ activations, attendedOn: '2026-12-10', serviceId: corte, baseCents: 5000, monthToDate: noMonth }),
    ).toEqual({ activationId: 'corte', ruleId: 'regra-corte', commissionCents: 1500 })
    expect(
      planCommissionEntry({ activations, attendedOn: '2026-12-10', serviceId: barba, baseCents: 3000, monthToDate: noMonth }),
    ).toEqual({ activationId: 'geral', ruleId: 'regra-geral', commissionCents: 1200 })
  })

  it('percentual arredonda ao centavo (meio para cima)', () => {
    const activations = [activation('geral', percent(3333))]

    expect(
      planCommissionEntry({ activations, attendedOn: '2026-12-10', serviceId: corte, baseCents: 4550, monthToDate: noMonth })
        .commissionCents,
    ).toBe(1517)
  })

  it('CA15: escalonada geral usa o faturamento do mês em todos os serviços (R$ 2.900 + R$ 200 → R$ 90)', () => {
    const tiers = { kind: 'tiered', tiers: [{ upToCents: 300000, percentageBp: 4000 }, { upToCents: null, percentageBp: 5000 }] } satisfies RuleTerms
    const activations = [activation('escalonada', tiers)]

    expect(
      planCommissionEntry({
        activations,
        attendedOn: '2026-12-10',
        serviceId: corte,
        baseCents: 20000,
        monthToDate: { allServicesCents: 290000, serviceCents: 0 },
      }).commissionCents,
    ).toBe(9000)
  })

  it('CA15: escalonada por serviço usa só o faturamento daquele serviço no mês', () => {
    const tiers = { kind: 'tiered', tiers: [{ upToCents: 10000, percentageBp: 4000 }, { upToCents: null, percentageBp: 5000 }] } satisfies RuleTerms
    const activations = [activation('corte', tiers, { serviceId: corte })]

    expect(
      planCommissionEntry({
        activations,
        attendedOn: '2026-12-10',
        serviceId: corte,
        baseCents: 5000,
        monthToDate: { allServicesCents: 500000, serviceCents: 10000 },
      }).commissionCents,
    ).toBe(2500)
  })

  it('CA16: sem ativação que valha no dia, o lançamento é zero e "sem regra"', () => {
    expect(
      planCommissionEntry({ activations: [], attendedOn: '2026-12-10', serviceId: corte, baseCents: 5000, monthToDate: noMonth }),
    ).toEqual({ activationId: null, ruleId: null, commissionCents: 0 })

    const futura = [activation('futura', percent(4000), { startsOn: '2026-12-20' })]
    expect(
      planCommissionEntry({ activations: futura, attendedOn: '2026-12-10', serviceId: corte, baseCents: 5000, monthToDate: noMonth }),
    ).toEqual({ activationId: null, ruleId: null, commissionCents: 0 })
  })

  it('CA13e: a regra de terça vale na terça; na quarta, a padrão', () => {
    const activations = [
      activation('padrao', percent(4000), { startsOn: '2026-11-01' }),
      activation('terca', percent(5000), { weekdays: [2] }),
    ]

    const on = (attendedOn: string) =>
      planCommissionEntry({ activations, attendedOn, serviceId: corte, baseCents: 5000, monthToDate: noMonth })

    expect(on('2026-12-08')).toMatchObject({ activationId: 'terca', commissionCents: 2500 })
    expect(on('2026-12-09')).toMatchObject({ activationId: 'padrao', commissionCents: 2000 })
  })
})

describe('monthBounds (R21: lançamentos do mês)', () => {
  it('do primeiro dia do mês ao primeiro do seguinte, virando o ano', () => {
    expect(monthBounds('2026-12')).toEqual({ fromDay: '2026-12-01', toDay: '2027-01-01' })
    expect(monthBounds('2027-02')).toEqual({ fromDay: '2027-02-01', toDay: '2027-03-01' })
  })

  it('o mês de uma data é o seu AAAA-MM', () => {
    expect(monthOf('2026-12-31')).toBe('2026-12')
  })
})
