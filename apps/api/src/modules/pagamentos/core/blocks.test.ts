import { describe, expect, it } from 'vitest'
import { planBlock, planUnblock } from './blocks'

const charge = { status: 'open' as const, barberUserId: 'leo' }

describe('planBlock (spec 004, R10)', () => {
  it('o gerente bloqueia para a barbearia; o barbeiro do atendimento, só para ele', () => {
    expect(planBlock({ charge, scope: 'barbershop', isManager: true, userId: 'ana' })).toEqual({
      ok: true,
      value: { scope: 'barbershop', barberUserId: null },
    })
    expect(planBlock({ charge, scope: 'barber', isManager: false, userId: 'leo' })).toEqual({
      ok: true,
      value: { scope: 'barber', barberUserId: 'leo' },
    })
  })

  it('barbeiro não bloqueia para a barbearia; gerente que não atendeu não bloqueia "para si"', () => {
    expect(planBlock({ charge, scope: 'barbershop', isManager: false, userId: 'leo' })).toEqual({
      ok: false,
      error: 'NOT_ALLOWED',
    })
    expect(planBlock({ charge, scope: 'barber', isManager: true, userId: 'ana' })).toEqual({
      ok: false,
      error: 'NOT_ALLOWED',
    })
  })

  it('quem não é gerente nem barbeiro do atendimento não vê a cobrança', () => {
    expect(planBlock({ charge, scope: 'barber', isManager: false, userId: 'bia' })).toEqual({
      ok: false,
      error: 'CHARGE_NOT_FOUND',
    })
  })

  it('só bloqueia quem tem cobrança em aberto (já quitada não serve)', () => {
    expect(planBlock({ charge: { ...charge, status: 'settled' }, scope: 'barbershop', isManager: true, userId: 'ana' })).toEqual({
      ok: false,
      error: 'NO_OPEN_CHARGE',
    })
  })
})

describe('planUnblock (spec 004, R10)', () => {
  it('o gerente desbloqueia qualquer bloqueio da barbearia; o barbeiro, só o dele', () => {
    expect(planUnblock({ block: { scope: 'barber', barberUserId: 'leo' }, isManager: true, userId: 'ana' }).ok).toBe(true)
    expect(planUnblock({ block: { scope: 'barber', barberUserId: 'leo' }, isManager: false, userId: 'leo' }).ok).toBe(true)
    expect(planUnblock({ block: { scope: 'barbershop', barberUserId: null }, isManager: false, userId: 'leo' })).toEqual({
      ok: false,
      error: 'BLOCK_NOT_FOUND',
    })
    expect(planUnblock({ block: { scope: 'barber', barberUserId: 'leo' }, isManager: false, userId: 'bia' })).toEqual({
      ok: false,
      error: 'BLOCK_NOT_FOUND',
    })
  })
})
