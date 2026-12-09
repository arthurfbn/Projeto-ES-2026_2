import { describe, expect, it } from 'vitest'
import { excludeSelf } from './self-booking'

const barbers = [{ userId: 'carlos', membershipId: 'm-carlos' }, { userId: 'bia', membershipId: 'm-bia' }]

describe('excludeSelf (spec 003, R7a)', () => {
  it('cliente que não é barbeiro da barbearia vê todos os barbeiros', () => {
    expect(excludeSelf({ barbers, clientUserId: 'cliente', requestedMembershipId: undefined })).toEqual({
      ok: true,
      value: barbers,
    })
  })

  it('CA18: o barbeiro não agenda com o próprio vínculo', () => {
    expect(excludeSelf({ barbers, clientUserId: 'carlos', requestedMembershipId: 'm-carlos' })).toEqual({
      ok: false,
      error: 'CANNOT_BOOK_SELF',
    })
  })

  it('CA18: o barbeiro agenda com outro barbeiro da mesma barbearia', () => {
    expect(excludeSelf({ barbers, clientUserId: 'carlos', requestedMembershipId: 'm-bia' })).toEqual({
      ok: true,
      value: [{ userId: 'bia', membershipId: 'm-bia' }],
    })
  })

  it('CA18: em "qualquer barbeiro", o próprio barbeiro sai das opções', () => {
    expect(excludeSelf({ barbers, clientUserId: 'carlos', requestedMembershipId: undefined })).toEqual({
      ok: true,
      value: [{ userId: 'bia', membershipId: 'm-bia' }],
    })
  })
})
