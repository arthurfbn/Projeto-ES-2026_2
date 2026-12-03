import { describe, expect, it } from 'vitest'
import {
  activationStatus,
  effectiveActivationAt,
  planActivation,
  planActivationEnd,
  type Activation,
} from './activation'

const today = '2026-12-01'
const corte = '11111111-1111-4111-8111-111111111111'
const barba = '22222222-2222-4222-8222-222222222222'

describe('planActivation (R18a; ADR-0025)', () => {
  it('sem fim: a regra vale daqui em diante', () => {
    expect(planActivation({ durationDays: null, startsOn: today, today })).toEqual({
      ok: true,
      value: { startsOn: today, endsOn: null },
    })
  })

  it('com duração: o fim é o último dia do período (01/12 + 31 dias = 31/12)', () => {
    expect(planActivation({ durationDays: 31, startsOn: '2026-12-01', today })).toEqual({
      ok: true,
      value: { startsOn: '2026-12-01', endsOn: '2026-12-31' },
    })
  })

  it('duração de um dia começa e termina no mesmo dia; vira o mês e o ano corretamente', () => {
    expect(planActivation({ durationDays: 1, startsOn: today, today }).ok && true).toBe(true)
    expect(planActivation({ durationDays: 1, startsOn: today, today })).toEqual({
      ok: true,
      value: { startsOn: today, endsOn: today },
    })
    expect(planActivation({ durationDays: 31, startsOn: '2026-12-15', today })).toEqual({
      ok: true,
      value: { startsOn: '2026-12-15', endsOn: '2027-01-14' },
    })
  })

  it('pode começar no futuro, nunca no passado (o que já foi lançado não é recalculado)', () => {
    expect(planActivation({ durationDays: null, startsOn: '2026-12-20', today }).ok).toBe(true)
    expect(planActivation({ durationDays: null, startsOn: '2026-11-30', today })).toEqual({
      ok: false,
      error: 'START_IN_PAST',
    })
  })
})

const activation = (overrides: Partial<Activation> = {}): Activation => ({
  id: 'a1',
  serviceId: null,
  startsOn: '2026-12-01',
  endsOn: null,
  createdAt: new Date('2026-12-01T10:00:00-03:00'),
  ...overrides,
})

describe('activationStatus', () => {
  it('agendada, vigente ou encerrada em relação a hoje', () => {
    expect(activationStatus(activation({ startsOn: '2026-12-02' }), today)).toBe('scheduled')
    expect(activationStatus(activation(), today)).toBe('active')
    expect(activationStatus(activation({ startsOn: '2026-11-01', endsOn: today }), today)).toBe('active')
    expect(activationStatus(activation({ startsOn: '2026-11-01', endsOn: '2026-11-30' }), today)).toBe('ended')
  })
})

describe('effectiveActivationAt (R19; precedência do ADR-0025)', () => {
  const padrao = activation({ id: 'padrao', startsOn: '2026-11-01', endsOn: null })
  const fimDeAno = activation({
    id: 'fim-de-ano',
    startsOn: '2026-12-01',
    endsOn: '2026-12-31',
    createdAt: new Date('2026-11-20T10:00:00-03:00'),
  })

  it('CA13: em dezembro vale a de fim de ano; em janeiro, a padrão volta sozinha', () => {
    const activations = [padrao, fimDeAno]

    expect(effectiveActivationAt({ activations, date: '2026-12-10', serviceId: corte })?.id).toBe('fim-de-ano')
    expect(effectiveActivationAt({ activations, date: '2027-01-05', serviceId: corte })?.id).toBe('padrao')
    expect(effectiveActivationAt({ activations, date: '2026-11-15', serviceId: corte })?.id).toBe('padrao')
  })

  it('a regra do serviço vence a geral, mesmo que a geral tenha começado depois', () => {
    const doCorte = activation({ id: 'corte', serviceId: corte, startsOn: '2026-11-01' })
    const activations = [doCorte, fimDeAno]

    expect(effectiveActivationAt({ activations, date: '2026-12-10', serviceId: corte })?.id).toBe('corte')
    expect(effectiveActivationAt({ activations, date: '2026-12-10', serviceId: barba })?.id).toBe('fim-de-ano')
  })

  it('no mesmo escopo e no mesmo dia de início, vale a ativação criada por último', () => {
    const antiga = activation({ id: 'antiga', createdAt: new Date('2026-12-01T09:00:00-03:00') })
    const nova = activation({ id: 'nova', createdAt: new Date('2026-12-01T11:00:00-03:00') })

    expect(effectiveActivationAt({ activations: [antiga, nova], date: today, serviceId: corte })?.id).toBe('nova')
    expect(effectiveActivationAt({ activations: [nova, antiga], date: today, serviceId: corte })?.id).toBe('nova')
  })

  it('fora de qualquer vigência, ou sem ativação, não há regra (lançamento "sem regra")', () => {
    expect(effectiveActivationAt({ activations: [], date: today, serviceId: corte })).toBeNull()
    expect(effectiveActivationAt({ activations: [fimDeAno], date: '2027-02-01', serviceId: corte })).toBeNull()
  })

  it('ativação encerrada antes do previsto deixa de valer no dia seguinte ao fim', () => {
    const encerrada = activation({ endsOn: '2026-12-05' })

    expect(effectiveActivationAt({ activations: [encerrada], date: '2026-12-05', serviceId: corte })?.id).toBe('a1')
    expect(effectiveActivationAt({ activations: [encerrada], date: '2026-12-06', serviceId: corte })).toBeNull()
  })
})

describe('planActivationEnd (encerrar antes do previsto)', () => {
  it('encerra hoje ou depois, nunca antes do início', () => {
    expect(planActivationEnd({ activation: activation({ startsOn: '2026-11-01' }), endsOn: today, today })).toEqual({
      ok: true,
      value: { endsOn: today },
    })
    expect(planActivationEnd({ activation: activation({ startsOn: '2026-11-01' }), endsOn: '2026-11-30', today })).toEqual({
      ok: false,
      error: 'END_IN_PAST',
    })
    expect(planActivationEnd({ activation: activation({ startsOn: '2026-12-10' }), endsOn: '2026-12-05', today })).toEqual({
      ok: false,
      error: 'INVALID_VALIDITY',
    })
  })

  it('só encurta: não estende o fim que a duração já definiu', () => {
    const comFim = activation({ endsOn: '2026-12-31' })

    expect(planActivationEnd({ activation: comFim, endsOn: '2027-01-15', today })).toEqual({ ok: false, error: 'CANNOT_EXTEND' })
    expect(planActivationEnd({ activation: comFim, endsOn: '2026-12-15', today }).ok).toBe(true)
  })

  it('ativação já encerrada não muda', () => {
    const encerrada = activation({ startsOn: '2026-11-01', endsOn: '2026-11-20' })

    expect(planActivationEnd({ activation: encerrada, endsOn: today, today })).toEqual({ ok: false, error: 'ALREADY_ENDED' })
  })
})
