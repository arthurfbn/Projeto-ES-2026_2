import { describe, expect, it } from 'vitest'
import { DISPUTE_NOTE_MAX_LENGTH, planDisputeDecision, planDisputeOpening } from './disputes'

const charge = { clientUserId: 'ze', status: 'open' as const }

describe('planDisputeOpening (spec 004, R12)', () => {
  it('o cliente da cobrança em aberto contesta, com comentário opcional', () => {
    expect(planDisputeOpening({ charge, userId: 'ze', note: '  Paguei em dinheiro ao Léo.  ' })).toEqual({
      ok: true,
      value: { note: 'Paguei em dinheiro ao Léo.' },
    })
    expect(planDisputeOpening({ charge, userId: 'ze', note: '   ' })).toEqual({ ok: true, value: { note: null } })
  })

  it('cobrança de outro cliente é como se não existisse', () => {
    expect(planDisputeOpening({ charge, userId: 'ana', note: null })).toEqual({ ok: false, error: 'CHARGE_NOT_FOUND' })
  })

  it('cobrança já quitada não é contestada', () => {
    expect(planDisputeOpening({ charge: { ...charge, status: 'settled' }, userId: 'ze', note: null })).toEqual({
      ok: false,
      error: 'ALREADY_SETTLED',
    })
  })

  it(`comentário até ${300} caracteres`, () => {
    expect(DISPUTE_NOTE_MAX_LENGTH).toBe(300)
    expect(planDisputeOpening({ charge, userId: 'ze', note: 'a'.repeat(301) })).toEqual({ ok: false, error: 'INVALID_NOTE' })
  })
})

describe('planDisputeDecision (spec 004, R12)', () => {
  it('só um gerente da barbearia decide, e só a contestação aberta', () => {
    expect(planDisputeDecision({ dispute: { status: 'open' }, isManager: true })).toEqual({ ok: true, value: undefined })
    expect(planDisputeDecision({ dispute: { status: 'open' }, isManager: false })).toEqual({
      ok: false,
      error: 'DISPUTE_NOT_FOUND',
    })
    for (const status of ['accepted', 'rejected'] as const) {
      expect(planDisputeDecision({ dispute: { status }, isManager: true })).toEqual({ ok: false, error: 'ALREADY_DECIDED' })
    }
  })
})
