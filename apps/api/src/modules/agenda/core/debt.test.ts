import { describe, expect, it } from 'vitest'
import { checkClientDebt } from './debt'

describe('checkClientDebt (spec 004, R8)', () => {
  it('CA6: cliente com cobrança em aberto não agenda; sem cobrança, agenda', () => {
    expect(checkClientDebt(5000)).toEqual({ ok: false, error: 'CLIENT_HAS_OPEN_CHARGES' })
    expect(checkClientDebt(1)).toEqual({ ok: false, error: 'CLIENT_HAS_OPEN_CHARGES' })
    expect(checkClientDebt(0)).toEqual({ ok: true, value: undefined })
  })
})
