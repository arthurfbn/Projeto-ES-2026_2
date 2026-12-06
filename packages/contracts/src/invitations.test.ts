import { describe, expect, it } from 'vitest'
import {
  acceptInvitationRequestSchema,
  createGigInvitationRequestSchema,
  createInvitationRequestSchema,
} from './invitations'

describe('createInvitationRequestSchema (R10)', () => {
  it('normaliza o e-mail e assume convite não exclusivo', () => {
    const parsed = createInvitationRequestSchema.parse({ email: '  Barbeiro@Exemplo.COM ', kind: 'barber' })

    expect(parsed).toEqual({ email: 'barbeiro@exemplo.com', kind: 'barber', isExclusive: false })
  })

  it('aceita só barbeiro ou gerente', () => {
    const parsed = createInvitationRequestSchema.safeParse({ email: 'a@exemplo.com', kind: 'diaria' })

    expect(parsed.success).toBe(false)
  })

  it('recusa e-mail inválido e campos desconhecidos', () => {
    expect(createInvitationRequestSchema.safeParse({ email: 'nao-e-email', kind: 'barber' }).success).toBe(false)
    expect(
      createInvitationRequestSchema.safeParse({ email: 'a@exemplo.com', kind: 'barber', barbershopId: 'x' }).success,
    ).toBe(false)
  })
})

describe('acceptInvitationRequestSchema (R14c)', () => {
  it('corpo vazio não confirma a saída', () => {
    expect(acceptInvitationRequestSchema.parse({})).toEqual({ confirmLeave: false, closeConflicts: false })
  })

  it('recusa campos desconhecidos', () => {
    expect(acceptInvitationRequestSchema.safeParse({ confirmLeave: true, userId: 'x' }).success).toBe(false)
  })
})

describe('createGigInvitationRequestSchema (R17)', () => {
  const valid = {
    email: ' Barbeiro@Exemplo.com ',
    date: '2026-12-12',
    startMinute: 540,
    endMinute: 1080,
    commissionRuleId: '55555555-5555-4555-8555-555555555555',
  }

  it('aceita data, período em minutos e regra, normalizando o e-mail', () => {
    expect(createGigInvitationRequestSchema.parse(valid)).toEqual({ ...valid, email: 'barbeiro@exemplo.com' })
  })

  it('recusa data fora do formato, minutos fora do dia e campos desconhecidos', () => {
    expect(createGigInvitationRequestSchema.safeParse({ ...valid, date: '12/12/2026' }).success).toBe(false)
    expect(createGigInvitationRequestSchema.safeParse({ ...valid, endMinute: 1500 }).success).toBe(false)
    expect(createGigInvitationRequestSchema.safeParse({ ...valid, isExclusive: true }).success).toBe(false)
  })
})
