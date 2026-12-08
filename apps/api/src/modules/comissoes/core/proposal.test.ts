import { describe, expect, it } from 'vitest'
import type { RuleTerms } from './catalog-rule'
import { countsForCommission, needsBarberAcceptance, proposalOpen, type ProposalActivation } from './proposal'

const pct = (percent: number): RuleTerms => ({ kind: 'percentage', percentageBp: percent * 100 })
const fixed = (cents: number): RuleTerms => ({ kind: 'fixed', fixedCents: cents })

let seq = 0
const activation = (terms: RuleTerms, overrides: Partial<ProposalActivation> = {}): ProposalActivation => ({
  id: `a${++seq}`,
  serviceId: null,
  startsOn: '2026-11-01',
  endsOn: null,
  weekdays: [],
  createdAt: new Date('2026-11-01T12:00:00Z'),
  acceptance: 'automatic',
  terms,
  ...overrides,
})

const candidate = (terms: RuleTerms, overrides: Partial<Omit<ProposalActivation, 'id' | 'createdAt' | 'acceptance'>> = {}) => ({
  serviceId: null,
  startsOn: '2026-12-10',
  endsOn: null,
  weekdays: [],
  terms,
  ...overrides,
})

const services = ['corte', 'barba']

describe('needsBarberAcceptance (spec 003, R18b)', () => {
  it('CA13c: em 40%, "Promo 35%" desfavorece (proposta); "50%" favorece (vale direto)', () => {
    const current = [activation(pct(40))]
    expect(needsBarberAcceptance({ candidate: candidate(pct(35)), current, serviceIds: services })).toBe(true)
    expect(needsBarberAcceptance({ candidate: candidate(pct(50)), current, serviceIds: services })).toBe(false)
    expect(needsBarberAcceptance({ candidate: candidate(pct(40)), current, serviceIds: services })).toBe(false)
  })

  it('sem comissão nenhuma, a primeira vale direto, mesmo baixa', () => {
    expect(needsBarberAcceptance({ candidate: candidate(pct(10)), current: [], serviceIds: services })).toBe(false)
  })

  it('fixa contra fixa compara o valor; tipos diferentes ou escalonada, na dúvida, é proposta', () => {
    expect(needsBarberAcceptance({ candidate: candidate(fixed(2000)), current: [activation(fixed(1500))], serviceIds: services })).toBe(false)
    expect(needsBarberAcceptance({ candidate: candidate(fixed(1000)), current: [activation(fixed(1500))], serviceIds: services })).toBe(true)
    expect(needsBarberAcceptance({ candidate: candidate(fixed(9000)), current: [activation(pct(40))], serviceIds: services })).toBe(true)
    const tiered: RuleTerms = { kind: 'tiered', tiers: [{ upToCents: null, percentageBp: 9000 }] }
    expect(needsBarberAcceptance({ candidate: candidate(tiered), current: [activation(pct(40))], serviceIds: services })).toBe(true)
  })

  it('dias da semana diferentes, na dúvida, é proposta', () => {
    expect(
      needsBarberAcceptance({ candidate: candidate(pct(50), { weekdays: [2] }), current: [activation(pct(40))], serviceIds: services }),
    ).toBe(true)
  })

  it('compara serviço a serviço com o que valeria: a regra do serviço manda mais que a geral', () => {
    // Corte tem 60% próprio; Barba usa a geral de 40%. Uma geral de 50% não muda o Corte e melhora a Barba.
    const current = [activation(pct(40)), activation(pct(60), { serviceId: 'corte' })]
    expect(needsBarberAcceptance({ candidate: candidate(pct(50)), current, serviceIds: services })).toBe(false)
    // Uma de 50% só para o Corte piora o Corte (60% → 50%).
    expect(needsBarberAcceptance({ candidate: candidate(pct(50), { serviceId: 'corte' }), current, serviceIds: services })).toBe(true)
  })

  it('olha o período inteiro: quando a temporária de 40% acaba, a nova passaria a valer no lugar dos 60%', () => {
    // 60% sem fim desde 01/11; "Dezembro 40%" de 01/12 a 15/12 (vence por ter começado depois).
    const current = [activation(pct(60)), activation(pct(40), { startsOn: '2026-12-01', endsOn: '2026-12-15' })]
    // A nova de 50% sem fim, a partir de 10/12, paga mais que os 40% até 15/12, mas menos que os 60% a partir de 16/12.
    expect(needsBarberAcceptance({ candidate: candidate(pct(50)), current, serviceIds: services })).toBe(true)
    // Terminando em 15/12, só substitui os 40%.
    expect(needsBarberAcceptance({ candidate: candidate(pct(50), { endsOn: '2026-12-15' }), current, serviceIds: services })).toBe(false)
  })

  it('a que começa depois da nova continua vencendo: não há prejuízo nesse trecho', () => {
    const current = [activation(pct(40)), activation(pct(60), { startsOn: '2026-12-20' })]
    expect(needsBarberAcceptance({ candidate: candidate(pct(50)), current, serviceIds: services })).toBe(false)
  })

  it('propostas pendentes ou recusadas não contam como a comissão atual', () => {
    const current = [activation(pct(40)), activation(pct(20), { acceptance: 'pending' }), activation(pct(10), { acceptance: 'declined' })]
    expect(needsBarberAcceptance({ candidate: candidate(pct(45)), current, serviceIds: services })).toBe(false)
  })

  it('ativação já encerrada não conta: sem nenhuma valendo no período, a nova vale direto', () => {
    const current = [activation(pct(80), { endsOn: '2026-11-30' })]
    expect(needsBarberAcceptance({ candidate: candidate(pct(30)), current, serviceIds: services })).toBe(false)
  })
})

describe('countsForCommission e proposalOpen (R18b)', () => {
  it('só ativação automática ou aceita entra na comissão', () => {
    expect(['automatic', 'pending', 'accepted', 'declined'].map((acceptance) => countsForCommission(acceptance as never))).toEqual([
      true,
      false,
      true,
      false,
    ])
  })

  it('CA13d: a proposta pode ser respondida até o dia do início; depois, cai', () => {
    const pending = { acceptance: 'pending' as const, startsOn: '2026-12-10' }
    expect(proposalOpen(pending, '2026-12-09')).toBe(true)
    expect(proposalOpen(pending, '2026-12-10')).toBe(true)
    expect(proposalOpen(pending, '2026-12-11')).toBe(false)
    expect(proposalOpen({ ...pending, acceptance: 'accepted' }, '2026-12-09')).toBe(false)
  })
})
