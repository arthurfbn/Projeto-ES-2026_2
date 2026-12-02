import { describe, expect, it } from 'vitest'
import {
  checkRuleTerms,
  planRuleCreation,
  planRuleDeletion,
  planRuleEnd,
  ruleStatus,
  type ExistingRule,
  type RuleTerms,
} from './commission-rule'

const today = '2026-12-01'
const percent40: RuleTerms = { kind: 'percentage', percentageBp: 4000 }
const corte = '11111111-1111-4111-8111-111111111111'

const existing = (overrides: Partial<ExistingRule> = {}): ExistingRule => ({
  id: '99999999-9999-4999-8999-999999999999',
  serviceId: null,
  validFrom: '2026-12-01',
  validUntil: null,
  ...overrides,
})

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

  it('escalonada inválida: vazia, última com limite, limite fora de ordem ou faixa sem limite no meio', () => {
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

describe('planRuleCreation (R18; decisão de 01/12: regra não é editada)', () => {
  it('cria regra geral a partir de hoje, sem fim', () => {
    const result = planRuleCreation({
      terms: percent40,
      serviceId: null,
      validFrom: today,
      validUntil: null,
      existing: [],
      today,
    })

    expect(result).toEqual({
      ok: true,
      value: { terms: percent40, serviceId: null, validFrom: today, validUntil: null },
    })
  })

  it('CA13: outra regra geral com vigência que se cruza dá erro', () => {
    const result = planRuleCreation({
      terms: { kind: 'percentage', percentageBp: 5000 },
      serviceId: null,
      validFrom: '2026-12-10',
      validUntil: null,
      existing: [existing()],
      today,
    })

    expect(result).toEqual({ ok: false, error: 'OVERLAPPING_RULE' })
  })

  it('regra geral depois do fim da anterior não se cruza', () => {
    const result = planRuleCreation({
      terms: { kind: 'percentage', percentageBp: 5000 },
      serviceId: null,
      validFrom: '2027-01-01',
      validUntil: null,
      existing: [existing({ validUntil: '2026-12-31' })],
      today,
    })

    expect(result.ok).toBe(true)
  })

  it('regra por serviço convive com a geral, mas não com outra do mesmo serviço', () => {
    const base = { terms: { kind: 'fixed', fixedCents: 1500 } as RuleTerms, validFrom: today, validUntil: null, today }

    expect(planRuleCreation({ ...base, serviceId: corte, existing: [existing()] }).ok).toBe(true)
    expect(planRuleCreation({ ...base, serviceId: corte, existing: [existing({ serviceId: corte })] })).toEqual({
      ok: false,
      error: 'OVERLAPPING_RULE',
    })
  })

  it('vigência não começa no passado (não recalcula o que já foi lançado)', () => {
    const result = planRuleCreation({
      terms: percent40,
      serviceId: null,
      validFrom: '2026-11-30',
      validUntil: null,
      existing: [],
      today,
    })

    expect(result).toEqual({ ok: false, error: 'START_IN_PAST' })
  })

  it('fim antes do início dá erro', () => {
    const result = planRuleCreation({
      terms: percent40,
      serviceId: null,
      validFrom: '2026-12-10',
      validUntil: '2026-12-09',
      existing: [],
      today,
    })

    expect(result).toEqual({ ok: false, error: 'INVALID_VALIDITY' })
  })

  it('termos inválidos dão o erro dos termos', () => {
    const result = planRuleCreation({
      terms: { kind: 'fixed', fixedCents: 0 },
      serviceId: null,
      validFrom: today,
      validUntil: null,
      existing: [],
      today,
    })

    expect(result).toEqual({ ok: false, error: 'INVALID_FIXED_AMOUNT' })
  })
})

describe('planRuleEnd (encerrar)', () => {
  it('encerra hoje ou depois, nunca antes do início', () => {
    expect(planRuleEnd({ rule: existing({ validFrom: '2026-11-01' }), validUntil: today, today })).toEqual({
      ok: true,
      value: { validUntil: today },
    })
    expect(planRuleEnd({ rule: existing({ validFrom: '2026-11-01' }), validUntil: '2026-11-30', today })).toEqual({
      ok: false,
      error: 'END_IN_PAST',
    })
    expect(planRuleEnd({ rule: existing({ validFrom: '2026-12-10' }), validUntil: '2026-12-05', today })).toEqual({
      ok: false,
      error: 'INVALID_VALIDITY',
    })
  })

  it('só encurta: não estende o fim já definido', () => {
    expect(planRuleEnd({ rule: existing({ validUntil: '2026-12-20' }), validUntil: '2026-12-25', today })).toEqual({
      ok: false,
      error: 'CANNOT_EXTEND',
    })
    expect(planRuleEnd({ rule: existing({ validUntil: '2026-12-20' }), validUntil: '2026-12-15', today }).ok).toBe(true)
  })

  it('regra já encerrada não muda', () => {
    expect(
      planRuleEnd({ rule: existing({ validFrom: '2026-11-01', validUntil: '2026-11-20' }), validUntil: today, today }),
    ).toEqual({ ok: false, error: 'RULE_ENDED' })
  })
})

describe('planRuleDeletion (excluir)', () => {
  it('só exclui regra que ainda não começou', () => {
    expect(planRuleDeletion({ rule: existing({ validFrom: '2026-12-02' }), today }).ok).toBe(true)
    expect(planRuleDeletion({ rule: existing({ validFrom: today }), today })).toEqual({
      ok: false,
      error: 'RULE_ALREADY_STARTED',
    })
  })
})

describe('ruleStatus', () => {
  it('agendada, vigente ou encerrada em relação a hoje', () => {
    expect(ruleStatus(existing({ validFrom: '2026-12-02' }), today)).toBe('scheduled')
    expect(ruleStatus(existing({ validFrom: today }), today)).toBe('active')
    expect(ruleStatus(existing({ validFrom: '2026-11-01', validUntil: today }), today)).toBe('active')
    expect(ruleStatus(existing({ validFrom: '2026-11-01', validUntil: '2026-11-30' }), today)).toBe('ended')
  })
})
