import { describe, expect, it } from 'vitest'
import { checkRuleTerms, planCatalogRule, type RuleTerms } from './catalog-rule'

const percent40: RuleTerms = { kind: 'percentage', percentageBp: 4000 }
const corte = '11111111-1111-4111-8111-111111111111'

describe('checkRuleTerms (R18)', () => {
  it('percentual de 0 a 100%, com até duas casas (pontos-base)', () => {
    expect(checkRuleTerms({ kind: 'percentage', percentageBp: 0 }).ok).toBe(true)
    expect(checkRuleTerms({ kind: 'percentage', percentageBp: 4250 }).ok).toBe(true)
    expect(checkRuleTerms({ kind: 'percentage', percentageBp: 10000 }).ok).toBe(true)
    expect(checkRuleTerms({ kind: 'percentage', percentageBp: 10001 })).toEqual({ ok: false, error: 'INVALID_PERCENTAGE' })
    expect(checkRuleTerms({ kind: 'percentage', percentageBp: -1 })).toEqual({ ok: false, error: 'INVALID_PERCENTAGE' })
    expect(checkRuleTerms({ kind: 'percentage', percentageBp: 42.5 })).toEqual({ ok: false, error: 'INVALID_PERCENTAGE' })
  })

  it('fixa em centavos maior que zero', () => {
    expect(checkRuleTerms({ kind: 'fixed', fixedCents: 1500 }).ok).toBe(true)
    expect(checkRuleTerms({ kind: 'fixed', fixedCents: 0 })).toEqual({ ok: false, error: 'INVALID_FIXED_AMOUNT' })
    expect(checkRuleTerms({ kind: 'fixed', fixedCents: 10.5 })).toEqual({ ok: false, error: 'INVALID_FIXED_AMOUNT' })
  })

  it('escalonada: faixas com limites crescentes e a última sem limite', () => {
    const tiers = [
      { upToCents: 300000, percentageBp: 4000 },
      { upToCents: null, percentageBp: 5000 },
    ]
    expect(checkRuleTerms({ kind: 'tiered', tiers }).ok).toBe(true)
    expect(checkRuleTerms({ kind: 'tiered', tiers: [{ upToCents: null, percentageBp: 4000 }] }).ok).toBe(true)
  })

  it('escalonada inválida: vazia, última com limite, limites fora de ordem ou sem limite no meio', () => {
    const invalid = { ok: false, error: 'INVALID_TIERS' }
    expect(checkRuleTerms({ kind: 'tiered', tiers: [] })).toEqual(invalid)
    expect(checkRuleTerms({ kind: 'tiered', tiers: [{ upToCents: 300000, percentageBp: 4000 }] })).toEqual(invalid)
    expect(
      checkRuleTerms({
        kind: 'tiered',
        tiers: [
          { upToCents: 300000, percentageBp: 4000 },
          { upToCents: 200000, percentageBp: 4500 },
          { upToCents: null, percentageBp: 5000 },
        ],
      }),
    ).toEqual(invalid)
    expect(
      checkRuleTerms({
        kind: 'tiered',
        tiers: [
          { upToCents: null, percentageBp: 4000 },
          { upToCents: null, percentageBp: 5000 },
        ],
      }),
    ).toEqual(invalid)
  })

  it('escalonada com percentual inválido numa faixa', () => {
    expect(
      checkRuleTerms({
        kind: 'tiered',
        tiers: [
          { upToCents: 300000, percentageBp: 4000 },
          { upToCents: null, percentageBp: 12000 },
        ],
      }),
    ).toEqual({ ok: false, error: 'INVALID_PERCENTAGE' })
  })
})

describe('planCatalogRule (R18; ADR-0025: catálogo da barbearia)', () => {
  const plan = (overrides: Partial<Parameters<typeof planCatalogRule>[0]> = {}) =>
    planCatalogRule({
      name: 'Padrão 40%',
      terms: percent40,
      serviceId: null,
      durationDays: null,
      weekdays: [],
      ...overrides,
    })

  it('regra geral sem fim entra no catálogo com o nome limpo', () => {
    expect(plan({ name: '  Padrão 40%  ' })).toEqual({
      ok: true,
      value: { name: 'Padrão 40%', terms: percent40, serviceId: null, durationDays: null, weekdays: [] },
    })
  })

  it('#82: dias da semana opcionais (0 = domingo … 6 = sábado), guardados em ordem e sem repetição', () => {
    expect(plan({ name: 'Terça 50%', weekdays: [2] })).toMatchObject({ ok: true, value: { weekdays: [2] } })
    expect(plan({ weekdays: [6, 0, 6] })).toMatchObject({ ok: true, value: { weekdays: [0, 6] } })
  })

  it('#82: os sete dias marcados equivalem a todos os dias (lista vazia)', () => {
    expect(plan({ weekdays: [0, 1, 2, 3, 4, 5, 6] })).toMatchObject({ ok: true, value: { weekdays: [] } })
  })

  it('#82: dia da semana fora de 0–6 não vale', () => {
    expect(plan({ weekdays: [7] })).toEqual({ ok: false, error: 'INVALID_WEEKDAYS' })
    expect(plan({ weekdays: [-1] })).toEqual({ ok: false, error: 'INVALID_WEEKDAYS' })
    expect(plan({ weekdays: [1.5] })).toEqual({ ok: false, error: 'INVALID_WEEKDAYS' })
  })

  it('regra de período guarda a duração em dias, e por serviço guarda o serviço', () => {
    expect(plan({ name: 'Fim de ano 50%', durationDays: 31 }).ok).toBe(true)
    expect(plan({ serviceId: corte }).ok).toBe(true)
  })

  it('nome vazio não vale', () => {
    expect(plan({ name: '   ' })).toEqual({ ok: false, error: 'INVALID_NAME' })
  })

  it('duração precisa ser um número inteiro de dias maior que zero', () => {
    expect(plan({ durationDays: 0 })).toEqual({ ok: false, error: 'INVALID_DURATION' })
    expect(plan({ durationDays: -5 })).toEqual({ ok: false, error: 'INVALID_DURATION' })
    expect(plan({ durationDays: 1.5 })).toEqual({ ok: false, error: 'INVALID_DURATION' })
  })

  it('termos inválidos dão o erro dos termos', () => {
    expect(plan({ terms: { kind: 'fixed', fixedCents: 0 } })).toEqual({ ok: false, error: 'INVALID_FIXED_AMOUNT' })
  })
})
