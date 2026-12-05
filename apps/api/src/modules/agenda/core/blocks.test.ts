import { describe, expect, it } from 'vitest'
import { applyClientBlocks } from './blocks'

const barbers = [{ userId: 'leo', membershipId: 'm-leo' }, { userId: 'bia', membershipId: 'm-bia' }]

describe('applyClientBlocks (spec 004, R10)', () => {
  it('sem bloqueio, nada muda', () => {
    expect(applyClientBlocks({ barbers, requestedMembershipId: undefined, blocks: { barbershop: false, barberUserIds: [] } })).toEqual({
      ok: true,
      value: barbers,
    })
  })

  it('CA7: bloqueado pela barbearia não agenda nela', () => {
    expect(
      applyClientBlocks({ barbers, requestedMembershipId: undefined, blocks: { barbershop: true, barberUserIds: [] } }),
    ).toEqual({ ok: false, error: 'CLIENT_BLOCKED' })
  })

  it('bloqueado pelo barbeiro não agenda com ele; em "qualquer barbeiro", ele sai das opções', () => {
    const blocks = { barbershop: false, barberUserIds: ['leo'] }
    expect(applyClientBlocks({ barbers, requestedMembershipId: 'm-leo', blocks })).toEqual({ ok: false, error: 'CLIENT_BLOCKED' })
    expect(applyClientBlocks({ barbers, requestedMembershipId: 'm-bia', blocks })).toEqual({ ok: true, value: barbers })
    expect(applyClientBlocks({ barbers, requestedMembershipId: undefined, blocks })).toEqual({
      ok: true,
      value: [{ userId: 'bia', membershipId: 'm-bia' }],
    })
  })
})
