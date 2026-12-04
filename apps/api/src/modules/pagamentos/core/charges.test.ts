import { describe, expect, it } from 'vitest'
import { checkClientDebt, planChargeCheckout, planOnSiteChargeSettlement } from './charges'

const open = { clientUserId: 'ze', status: 'open' as const }

describe('checkClientDebt (spec 004, R8)', () => {
  it('CA6: cliente com cobrança em aberto não agenda; sem cobrança, agenda', () => {
    expect(checkClientDebt(5000)).toEqual({ ok: false, error: 'CLIENT_HAS_OPEN_CHARGES' })
    expect(checkClientDebt(0)).toEqual({ ok: true, value: undefined })
  })
})

describe('planChargeCheckout (R9, online)', () => {
  it('o próprio cliente quita a cobrança aberta', () => {
    expect(planChargeCheckout({ charge: open, userId: 'ze' })).toEqual({ ok: true, value: undefined })
  })

  it('cobrança de outro cliente é como se não existisse', () => {
    expect(planChargeCheckout({ charge: open, userId: 'ana' })).toEqual({ ok: false, error: 'CHARGE_NOT_FOUND' })
  })

  it('cobrança já quitada não é paga de novo', () => {
    expect(planChargeCheckout({ charge: { ...open, status: 'settled' }, userId: 'ze' })).toEqual({
      ok: false,
      error: 'ALREADY_SETTLED',
    })
  })
})

describe('planOnSiteChargeSettlement (R9, no local)', () => {
  it('o barbeiro do agendamento ou um gerente da barbearia registra a quitação', () => {
    expect(planOnSiteChargeSettlement({ charge: open, isAppointmentBarber: true, isManager: false }).ok).toBe(true)
    expect(planOnSiteChargeSettlement({ charge: open, isAppointmentBarber: false, isManager: true }).ok).toBe(true)
  })

  it('os demais não veem a cobrança', () => {
    expect(planOnSiteChargeSettlement({ charge: open, isAppointmentBarber: false, isManager: false })).toEqual({
      ok: false,
      error: 'CHARGE_NOT_FOUND',
    })
  })

  it('cobrança já quitada não é quitada de novo', () => {
    expect(
      planOnSiteChargeSettlement({ charge: { ...open, status: 'settled' }, isAppointmentBarber: true, isManager: false }),
    ).toEqual({ ok: false, error: 'ALREADY_SETTLED' })
  })
})
