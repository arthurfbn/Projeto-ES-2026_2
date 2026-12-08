import { describe, expect, it } from 'vitest'
import { findGigConflicts, planGigAcceptance, planGigInvitation, type OtherShopAvailability } from './gig'
import type { InvitationRecord, InviteeSituation } from './invitation'

const barbershopId = '33333333-3333-4333-8333-333333333333'
const otherShopId = '44444444-4444-4444-8444-444444444444'
const managerId = '11111111-1111-4111-8111-111111111111'
const inviteeId = '22222222-2222-4222-8222-222222222222'
const ruleId = '55555555-5555-4555-8555-555555555555'
const now = new Date('2026-12-07T10:00:00-03:00') // segunda

/** Sábado 12/12, 09:00–18:00 (CA12). */
const saturday = { date: '2026-12-12', startMinute: 9 * 60, endMinute: 18 * 60 }
const newcomer: InviteeSituation = { isManager: false, membership: null, pendingKinds: [] }
const anyDay = { id: ruleId, weekdays: [] }

const invite = (overrides: Partial<Parameters<typeof planGigInvitation>[0]> = {}) =>
  planGigInvitation({
    barbershopId,
    invitedByUserId: managerId,
    invitee: { id: inviteeId, situation: newcomer },
    period: saturday,
    rule: anyDay,
    now,
    ...overrides,
  })

describe('planGigInvitation (R17, R18; ADR-0026)', () => {
  it('convite de diária: não exclusivo, com data, período e regra, expira em 7 dias se o período for depois', () => {
    expect(invite({ period: { ...saturday, date: '2026-12-19' } })).toEqual({
      ok: true,
      value: {
        barbershopId,
        invitedByUserId: managerId,
        inviteeUserId: inviteeId,
        kind: 'gig',
        isExclusive: false,
        createdAt: now,
        expiresAt: new Date('2026-12-14T10:00:00-03:00'),
        gig: { date: '2026-12-19', startMinute: 540, endMinute: 1080, commissionRuleId: ruleId },
      },
    })
  })

  it('expira no início do período quando ele vem antes de 7 dias', () => {
    const result = invite()
    expect(result.ok && result.value.expiresAt).toEqual(new Date('2026-12-12T09:00:00-03:00'))
  })

  it('quem já tem vínculo de diária aqui pode receber outra diária', () => {
    expect(invite({ invitee: { id: inviteeId, situation: { ...newcomer, membership: 'gig' } } }).ok).toBe(true)
  })

  it('várias diárias pendentes para o mesmo barbeiro são permitidas (datas diferentes)', () => {
    expect(invite({ invitee: { id: inviteeId, situation: { ...newcomer, pendingKinds: ['gig'] } } }).ok).toBe(true)
  })

  it.each([
    ['usuário sem conta', null, 'USER_NOT_FOUND'],
    ['vínculo fixo ativo aqui', { ...newcomer, membership: 'active' as const }, 'ALREADY_BARBER'],
    ['vínculo fixo inativo aqui', { ...newcomer, membership: 'inactive' as const }, 'INACTIVE_MEMBERSHIP'],
  ])('recusa %s', (_, situation, error) => {
    expect(invite({ invitee: situation === null ? null : { id: inviteeId, situation } })).toEqual({ ok: false, error })
  })

  it.each([
    ['fim antes do início', { ...saturday, startMinute: 600, endMinute: 540 }],
    ['fora dos passos de 15 minutos', { ...saturday, startMinute: 545 }],
    ['data inválida', { ...saturday, date: '2026-02-30' }],
  ])('recusa período inválido: %s', (_, period) => {
    expect(invite({ period })).toEqual({ ok: false, error: 'INVALID_GIG_PERIOD' })
  })

  it('recusa período que já começou', () => {
    expect(invite({ period: { date: '2026-12-07', startMinute: 9 * 60, endMinute: 18 * 60 } })).toEqual({
      ok: false,
      error: 'GIG_IN_PAST',
    })
  })

  it('recusa regra inexistente na barbearia e regra que não vale naquele dia da semana', () => {
    expect(invite({ rule: null })).toEqual({ ok: false, error: 'RULE_NOT_FOUND' })
    expect(invite({ rule: { id: ruleId, weekdays: [1, 2, 3, 4, 5] } })).toEqual({
      ok: false,
      error: 'RULE_NOT_ON_WEEKDAY',
    })
    expect(invite({ rule: { id: ruleId, weekdays: [6] } }).ok).toBe(true)
  })
})

const availability = (overrides: Partial<OtherShopAvailability> = {}): OtherShopAvailability => ({
  id: 'av-1',
  barbershopId: otherShopId,
  barbershopName: 'Navalha',
  weekday: 6,
  startMinute: 8 * 60,
  endMinute: 12 * 60,
  validFrom: '2026-12-01',
  validUntil: null,
  ...overrides,
})

const appointmentAt = (id: string, start: string, end: string) => ({
  id,
  barbershopId: otherShopId,
  barbershopName: 'Navalha',
  startsAt: new Date(`2026-12-12T${start}:00-03:00`),
  endsAt: new Date(`2026-12-12T${end}:00-03:00`),
})

const at = (time: string) => new Date(`2026-12-12T${time}:00-03:00`)

describe('findGigConflicts (R18)', () => {
  it('sem disponibilidade nem agendamento em outra barbearia no período: nenhum conflito', () => {
    expect(
      findGigConflicts({
        gig: saturday,
        availabilities: [
          availability({ weekday: 5 }),
          availability({ startMinute: 18 * 60, endMinute: 20 * 60 }),
          availability({ validUntil: '2026-12-11' }),
          availability({ validFrom: '2026-12-13' }),
        ],
        appointments: [appointmentAt('a-1', '18:00', '18:30')],
      }),
    ).toEqual([])
  })

  it('CA12: disponibilidade e agendamento na outra barbearia viram o intervalo que cruza, com o agendamento', () => {
    expect(
      findGigConflicts({
        gig: saturday,
        availabilities: [availability()],
        appointments: [appointmentAt('a-1', '10:00', '10:30')],
      }),
    ).toEqual([
      {
        barbershopId: otherShopId,
        barbershopName: 'Navalha',
        intervals: [{ startsAt: at('09:00'), endsAt: at('12:00') }],
        appointments: [{ id: 'a-1', startsAt: at('10:00'), endsAt: at('10:30') }],
      },
    ])
  })

  it('junta intervalos que se cruzam ou se encostam e corta o agendamento no período', () => {
    const [conflict] = findGigConflicts({
      gig: saturday,
      availabilities: [availability({ startMinute: 13 * 60, endMinute: 15 * 60 })],
      appointments: [appointmentAt('a-1', '08:30', '09:30'), appointmentAt('a-2', '15:00', '15:30')],
    })
    expect(conflict?.intervals).toEqual([
      { startsAt: at('09:00'), endsAt: at('09:30') },
      { startsAt: at('13:00'), endsAt: at('15:30') },
    ])
  })

  it('separa por barbearia, em ordem de nome', () => {
    const conflicts = findGigConflicts({
      gig: saturday,
      availabilities: [
        availability(),
        availability({ id: 'av-2', barbershopId: barbershopId, barbershopName: 'Afiada' }),
      ],
      appointments: [],
    })
    expect(conflicts.map((conflict) => conflict.barbershopName)).toEqual(['Afiada', 'Navalha'])
  })
})

const invitation: InvitationRecord = {
  id: '66666666-6666-4666-8666-666666666666',
  barbershopId,
  invitedByUserId: managerId,
  inviteeUserId: inviteeId,
  kind: 'gig',
  isExclusive: false,
  status: 'pending',
  expiresAt: new Date('2026-12-12T09:00:00-03:00'),
  gig: { ...saturday, commissionRuleId: ruleId },
}

const accept = (overrides: Partial<Parameters<typeof planGigAcceptance>[0]> = {}) =>
  planGigAcceptance({
    invitation,
    userId: inviteeId,
    now,
    membershipHere: null,
    otherMemberships: [],
    availabilities: [],
    appointments: [],
    closeConflicts: false,
    ...overrides,
  })

describe('planGigAcceptance (R17, R18; ADR-0026)', () => {
  it('sem conflito: vínculo de diária não exclusivo, disponibilidade só na data e a regra ativada na data', () => {
    expect(accept()).toEqual({
      ok: true,
      value: {
        invitationId: invitation.id,
        acceptedAt: now,
        barbershopId,
        membership: {
          barberUserId: inviteeId,
          hiredAt: now,
          approvedByUserId: managerId,
          isExclusive: false,
          acceptsAppointments: true,
          isActive: true,
        },
        availability: { weekday: 6, startMinute: 540, endMinute: 1080, validFrom: '2026-12-12', validUntil: '2026-12-12' },
        closures: [],
        availabilityCuts: [],
        activation: { ruleId, date: '2026-12-12' },
      },
    })
  })

  it('CA12: com conflito e sem escolher fechar a agenda, não aceita (a tela de conflitos decide)', () => {
    expect(accept({ availabilities: [availability()] })).toEqual({ ok: false, error: 'GIG_CONFLICTS' })
  })

  it('CA12: fechar a agenda fecha cada intervalo que cruza e recorta a disponibilidade da outra barbearia na data', () => {
    const result = accept({
      availabilities: [availability({ startMinute: 8 * 60, endMinute: 20 * 60, validUntil: '2026-12-31' })],
      appointments: [appointmentAt('a-1', '10:00', '10:30')],
      closeConflicts: true,
    })
    expect(result.ok && result.value.closures).toEqual([
      { barbershopId: otherShopId, startsAt: at('09:00'), endsAt: at('18:00') },
    ])
    expect(result.ok && result.value.availabilityCuts).toEqual([
      {
        sourceId: 'av-1',
        replacements: [
          { weekday: 6, startMinute: 480, endMinute: 1200, validFrom: '2026-12-01', validUntil: '2026-12-11' },
          { weekday: 6, startMinute: 480, endMinute: 1200, validFrom: '2026-12-13', validUntil: '2026-12-31' },
          { weekday: 6, startMinute: 480, endMinute: 540, validFrom: '2026-12-12', validUntil: '2026-12-12' },
          { weekday: 6, startMinute: 1080, endMinute: 1200, validFrom: '2026-12-12', validUntil: '2026-12-12' },
        ],
      },
    ])
  })

  it('recorte de disponibilidade que começa na data e sem fim: só o que sobra depois e no próprio dia', () => {
    const result = accept({
      availabilities: [availability({ startMinute: 9 * 60, endMinute: 12 * 60, validFrom: '2026-12-12' })],
      closeConflicts: true,
    })
    expect(result.ok && result.value.availabilityCuts).toEqual([
      {
        sourceId: 'av-1',
        replacements: [{ weekday: 6, startMinute: 540, endMinute: 720, validFrom: '2026-12-13', validUntil: null }],
      },
    ])
  })

  it.each([
    ['convite de outro usuário', { userId: managerId }, 'INVITATION_NOT_FOUND'],
    ['convite já respondido', { invitation: { ...invitation, status: 'declined' as const } }, 'INVITATION_NOT_PENDING'],
    ['convite expirado (o período começou)', { now: new Date('2026-12-12T09:00:00-03:00') }, 'INVITATION_EXPIRED'],
    ['virou barbeiro fixo aqui', { membershipHere: 'active' as const }, 'ALREADY_BARBER'],
    [
      'vínculo exclusivo ativo em outra barbearia',
      { otherMemberships: [{ id: 'm-1', barbershopId: otherShopId, barbershopName: 'Navalha', isExclusive: true }] },
      'EXCLUSIVE_MEMBERSHIP_ELSEWHERE',
    ],
  ])('recusa: %s', (_, overrides, error) => {
    expect(accept(overrides)).toEqual({ ok: false, error })
  })
})
