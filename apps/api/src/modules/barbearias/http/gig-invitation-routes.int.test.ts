import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appointmentResponseSchema,
  barbershopResponseSchema,
  gigConflictsResponseSchema,
  noticeListResponseSchema,
  receivedInvitationListResponseSchema,
  sentInvitationListResponseSchema,
  sentInvitationResponseSchema,
  serviceResponseSchema,
  slotsResponseSchema,
} from '@shavey/contracts'
import { buildApp } from '../../../app'
import { fixedClock } from '../../../shared/clock'
import { createDb } from '../../../shared/db/prisma'
import { createAgendaModule, createGigSchedule } from '../../agenda'
import type { GigPorts } from '../app/ports'
import { createNoticePublisher, createNoticesModule } from '../../avisos'
import { createCommissionLedger, createGigCommissions } from '../../comissoes'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from '../../identidade'
import { createBarbershopProfilesQuery, createBarbershopsModule, createBookingCatalog } from '../index'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)

/** Segunda 07/12, 10:00. A diária é no sábado 12/12. */
const monday = '2026-12-07T10:00:00-03:00'
const saturdayAt = (time: string) => `2026-12-12T${time}:00-03:00`
const iso = (time: string) => new Date(saturdayAt(time)).toISOString()

/** Erros que o aceite da diária mandou para o relatório de erros (ADR-0017). */
let captured: { error: unknown; context?: Record<string, unknown> }[] = []

async function makeApp(gigOverrides: Partial<GigPorts> = {}) {
  const clock = fixedClock(monday)
  const identity = createIdentityModule({
    db,
    clock,
    profiles: createBarbershopProfilesQuery(db),
    authRateLimit: { max: 1000, timeWindow: '1 minute' },
  })
  const users = createUserDirectory(db)
  const notices = createNoticePublisher(db)
  const agendaOptions = {
    db,
    clock,
    requireUser: identity.requireUser,
    catalog: createBookingCatalog(db),
    users,
    notices,
    commissions: createCommissionLedger(db),
  }
  return buildApp({
    probe: { isUp: async () => true },
    errorReporter: { capture() {}, async flush() {} },
    version: 'test',
    modules: [
      identity,
      createBarbershopsModule({
        db,
        clock,
        requireUser: identity.requireUser,
        users,
        gig: {
          schedule: createGigSchedule(agendaOptions),
          commissions: createGigCommissions(db),
          notices,
          errors: { capture: (error, context) => void captured.push({ error, context }), async flush() {} },
          ...gigOverrides,
        },
      }),
      createAgendaModule(agendaOptions),
      createNoticesModule({ db, requireUser: identity.requireUser }),
    ],
  })
}

type App = Awaited<ReturnType<typeof makeApp>>

function call(app: App, token: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  return app.inject({ method, url, payload: payload as object, cookies: { [SESSION_COOKIE]: token } })
}

async function signUp(app: App, name: string, email: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/auth/signup',
    payload: { name, email, phone: '11987654321', password: 'segredo123' },
  })
  return response.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? ''
}

const newShop = (name: string, alsoBarber: boolean) => ({
  name,
  cep: '01310100',
  street: 'Avenida Paulista',
  number: '1578',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
  alsoBarber,
})

async function createShop(app: App, token: string, name: string, alsoBarber: boolean) {
  return barbershopResponseSchema.parse((await call(app, token, 'POST', '/barbershops', newShop(name, alsoBarber))).json())
    .barbershop.id
}

async function corteIn(app: App, token: string, shopId: string) {
  const response = await call(app, token, 'POST', `/barbershops/${shopId}/services`, {
    name: 'Corte',
    priceCents: 5000,
    durationMinutes: 30,
  })
  return serviceResponseSchema.parse(response.json()).service.id
}

/**
 * CA12: Léo atende na Navalha (dele) aos sábados, 08:00–12:00, e o Zé agendou com ele sábado 10:00.
 * Ana, da Capital, convida o Léo para uma diária no sábado 12/12, 09:00–18:00, com a regra "Diária 40%".
 */
async function scenario(app: App) {
  const leo = await signUp(app, 'Léo', 'leo@exemplo.com')
  const navalha = await createShop(app, leo, 'Navalha', true)
  const navalhaCorte = await corteIn(app, leo, navalha)
  const leoAtNavalha = (await db.barberMembership.findFirstOrThrow({ where: { barbershopId: navalha } })).id
  await call(app, leo, 'PUT', `/barbershops/${navalha}/memberships/${leoAtNavalha}/services/${navalhaCorte}`, {})
  await call(app, leo, 'POST', `/memberships/${leoAtNavalha}/availability`, {
    weekday: 6,
    startMinute: 8 * 60,
    endMinute: 12 * 60,
    validFrom: '2026-12-01',
  })

  const ze = await signUp(app, 'Zé', 'ze@exemplo.com')
  const booked = await call(app, ze, 'POST', `/barbershops/${navalha}/appointments`, {
    serviceId: navalhaCorte,
    membershipId: leoAtNavalha,
    startsAt: saturdayAt('10:00'),
    paymentMethod: 'on_site',
  })
  const appointmentId = appointmentResponseSchema.parse(booked.json()).appointment.id

  const ana = await signUp(app, 'Ana', 'ana@exemplo.com')
  const capital = await createShop(app, ana, 'Capital', false)
  const capitalCorte = await corteIn(app, ana, capital)
  const rule = await db.commissionRule.create({
    data: { barbershopId: capital, name: 'Diária 40%', kind: 'percentage', percentageBp: 4000 },
  })
  return { leo, ze, ana, navalha, capital, capitalCorte, leoAtNavalha, appointmentId, ruleId: rule.id }
}

const gigPayload = (ruleId: string, overrides: object = {}) => ({
  email: 'leo@exemplo.com',
  date: '2026-12-12',
  startMinute: 9 * 60,
  endMinute: 18 * 60,
  commissionRuleId: ruleId,
  ...overrides,
})

async function inviteGig(app: App, token: string, shopId: string, ruleId: string) {
  const response = await call(app, token, 'POST', `/barbershops/${shopId}/gig-invitations`, gigPayload(ruleId))
  expect(response.statusCode).toBe(201)
  return sentInvitationResponseSchema.parse(response.json()).invitation
}

beforeEach(async () => {
  captured = []
  await db.$executeRaw`TRUNCATE TABLE commission_activations, commission_rules, schedule_closures, notices, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('convite de diária (R17)', () => {
  it('o gerente convida com data, período e regra; o convidado recebe aviso e vê a diária; expira no início', async () => {
    const app = await makeApp()
    const { leo, ana, capital, ruleId } = await scenario(app)

    const invitation = await inviteGig(app, ana, capital, ruleId)
    expect(invitation).toMatchObject({ kind: 'gig', isExclusive: false, status: 'pending', expiresAt: iso('09:00') })

    const received = receivedInvitationListResponseSchema.parse((await call(app, leo, 'GET', '/invitations')).json())
    expect(received.invitations).toEqual([
      expect.objectContaining({
        id: invitation.id,
        barbershopName: 'Capital',
        kind: 'gig',
        gig: { date: '2026-12-12', startMinute: 540, endMinute: 1080, ruleName: 'Diária 40%' },
      }),
    ])
    const sent = sentInvitationListResponseSchema.parse((await call(app, ana, 'GET', `/barbershops/${capital}/invitations`)).json())
    expect(sent.invitations).toEqual([
      expect.objectContaining({ invitee: { name: 'Léo' }, kind: 'gig', gig: expect.objectContaining({ ruleName: 'Diária 40%' }) }),
    ])

    const notices = noticeListResponseSchema.parse((await call(app, leo, 'GET', '/me/notices')).json())
    expect(notices.notices).toEqual([
      expect.objectContaining({
        kind: 'gig_invitation',
        barbershopId: capital,
        message: 'Capital convidou você para uma diária em 12/12, das 09:00 às 18:00.',
      }),
    ])
  })

  it('só gerente da barbearia convida; regra de outra barbearia, período inválido e barbeiro fixo são recusados', async () => {
    const app = await makeApp()
    const { leo, ana, navalha, capital, ruleId } = await scenario(app)

    expect((await call(app, leo, 'POST', `/barbershops/${capital}/gig-invitations`, gigPayload(ruleId))).statusCode).toBe(403)

    const otherShopRule = await call(app, leo, 'POST', `/barbershops/${navalha}/gig-invitations`, gigPayload(ruleId, { email: 'ana@exemplo.com' }))
    expect(otherShopRule.statusCode).toBe(422)
    expect(otherShopRule.json()).toMatchObject({ error: 'RULE_NOT_FOUND', fields: { commissionRuleId: expect.any(String) } })

    const backwards = await call(app, ana, 'POST', `/barbershops/${capital}/gig-invitations`, gigPayload(ruleId, { startMinute: 1080, endMinute: 540 }))
    expect(backwards.json()).toMatchObject({ error: 'INVALID_GIG_PERIOD' })

    const navalhaRule = await db.commissionRule.create({
      data: { barbershopId: navalha, name: 'Padrão', kind: 'percentage', percentageBp: 5000 },
    })
    const alreadyBarber = await call(app, leo, 'POST', `/barbershops/${navalha}/gig-invitations`, gigPayload(navalhaRule.id))
    expect(alreadyBarber.statusCode).toBe(409)
    expect(alreadyBarber.json()).toMatchObject({ error: 'ALREADY_BARBER' })
  })
})

describe('aceite de diária com conflitos (R18, CA12)', () => {
  it('mostra a tela de conflitos; sem fechar a agenda nada muda', async () => {
    const app = await makeApp()
    const { leo, ze, ana, navalha, capital, appointmentId, ruleId } = await scenario(app)
    const invitation = await inviteGig(app, ana, capital, ruleId)

    const conflicts = gigConflictsResponseSchema.parse((await call(app, leo, 'GET', `/invitations/${invitation.id}/conflicts`)).json())
    expect(conflicts.conflicts).toEqual([
      {
        barbershopId: navalha,
        barbershopName: 'Navalha',
        intervals: [{ startsAt: iso('09:00'), endsAt: iso('12:00') }],
        appointments: [{ id: appointmentId, startsAt: iso('10:00'), endsAt: iso('10:30') }],
      },
    ])
    expect((await call(app, ze, 'GET', `/invitations/${invitation.id}/conflicts`)).statusCode).toBe(404)

    const refused = await call(app, leo, 'POST', `/invitations/${invitation.id}/accept`, {})
    expect(refused.statusCode).toBe(409)
    expect(refused.json()).toMatchObject({ error: 'GIG_CONFLICTS' })
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).not.toBe('cancelled')
    expect(await db.barberMembership.count({ where: { barbershopId: capital } })).toBe(0)
    expect((await db.invitation.findUniqueOrThrow({ where: { id: invitation.id } })).status).toBe('pending')
  })

  it('fechar a agenda cancela o conflito com 100% e o sábado vira disponibilidade na nova barbearia', async () => {
    const app = await makeApp()
    const { leo, ana, navalha, capital, capitalCorte, leoAtNavalha, appointmentId, ruleId } = await scenario(app)
    const invitation = await inviteGig(app, ana, capital, ruleId)

    const accepted = await call(app, leo, 'POST', `/invitations/${invitation.id}/accept`, { closeConflicts: true })
    expect(accepted.statusCode).toBe(200)
    expect(accepted.json()).toEqual({ barbershopId: capital, kind: 'gig' })

    const appointment = await db.appointment.findUniqueOrThrow({ where: { id: appointmentId } })
    expect(appointment).toMatchObject({ status: 'cancelled', cancelledBy: 'barber', refundablePercentage: 100 })
    const closures = await db.scheduleClosure.findMany({ where: { barbershopId: navalha } })
    expect(closures.map(({ startsAt, endsAt }) => [startsAt.toISOString(), endsAt.toISOString()])).toEqual([
      [iso('09:00'), iso('12:00')],
    ])

    const gigMembership = await db.barberMembership.findFirstOrThrow({ where: { barbershopId: capital } })
    expect(gigMembership).toMatchObject({ kind: 'gig', isExclusive: false, isActive: true, acceptsAppointments: true })
    const dates = (rows: Array<{ startMinute: number; endMinute: number; validFrom: Date; validUntil: Date | null }>) =>
      rows
        .map((row) => [row.startMinute, row.endMinute, row.validFrom.toISOString().slice(0, 10), row.validUntil?.toISOString().slice(0, 10) ?? null])
        .sort((a, b) => String(a[2]).localeCompare(String(b[2])) || Number(a[0]) - Number(b[0]))
    expect(dates(await db.barberAvailability.findMany({ where: { membershipId: gigMembership.id } }))).toEqual([
      [540, 1080, '2026-12-12', '2026-12-12'],
    ])
    expect(dates(await db.barberAvailability.findMany({ where: { membershipId: leoAtNavalha } }))).toEqual([
      [480, 720, '2026-12-01', '2026-12-11'],
      [480, 540, '2026-12-12', '2026-12-12'],
      [480, 720, '2026-12-13', null],
    ])

    const slots = slotsResponseSchema.parse(
      (await call(app, ana, 'GET', `/barbershops/${capital}/services/${capitalCorte}/slots?date=2026-12-12`)).json(),
    )
    expect(slots.slots[0]).toMatchObject({ startsAt: iso('09:00'), barber: { name: 'Léo', priceCents: 5000 } })

    const activations = await db.commissionActivation.findMany({ where: { membershipId: gigMembership.id } })
    expect(activations.map((activation) => [activation.ruleId, activation.startsOn.toISOString().slice(0, 10), activation.endsOn?.toISOString().slice(0, 10)])).toEqual([
      [ruleId, '2026-12-12', '2026-12-12'],
    ])
  })

  it('dois aceites ao mesmo tempo (duplo clique, duas abas): um vale, o outro dá 409 e não fecha nada de novo', async () => {
    const app = await makeApp()
    const { leo, ana, navalha, capital, ruleId } = await scenario(app)
    const invitation = await inviteGig(app, ana, capital, ruleId)

    const accept = () => call(app, leo, 'POST', `/invitations/${invitation.id}/accept`, { closeConflicts: true })
    const responses = await Promise.all([accept(), accept()])

    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409])
    expect(await db.scheduleClosure.count({ where: { barbershopId: navalha } })).toBe(1)
    expect(await db.barberMembership.count({ where: { barbershopId: capital } })).toBe(1)
  })

  it('se a ativação da regra falha, a diária vale e o erro vai para o relatório', async () => {
    const commissions = createGigCommissions(db)
    const app = await makeApp({
      commissions: {
        ...commissions,
        activateForDay: async () => {
          throw new Error('comissões fora do ar')
        },
      },
    })
    const { leo, ana, capital, ruleId } = await scenario(app)
    const invitation = await inviteGig(app, ana, capital, ruleId)

    const accepted = await call(app, leo, 'POST', `/invitations/${invitation.id}/accept`, { closeConflicts: true })

    expect(accepted.statusCode).toBe(200)
    expect(await db.barberMembership.findFirstOrThrow({ where: { barbershopId: capital } })).toMatchObject({ kind: 'gig', isActive: true })
    expect(captured).toHaveLength(1)
    expect(captured[0]?.context).toMatchObject({ step: 'gig_commission_activation', invitationId: invitation.id })
  })

  it('recusar o convite não muda nada; o gerente também pode cancelar um pendente', async () => {
    const app = await makeApp()
    const { leo, ana, capital, appointmentId, ruleId } = await scenario(app)
    const declined = await inviteGig(app, ana, capital, ruleId)

    expect((await call(app, leo, 'POST', `/invitations/${declined.id}/decline`)).statusCode).toBe(204)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).not.toBe('cancelled')
    expect(await db.barberMembership.count({ where: { barbershopId: capital } })).toBe(0)

    const canceled = await inviteGig(app, ana, capital, ruleId)
    expect((await call(app, ana, 'POST', `/barbershops/${capital}/invitations/${canceled.id}/cancel`)).statusCode).toBe(204)
    expect((await call(app, leo, 'POST', `/invitations/${canceled.id}/accept`, { closeConflicts: true })).json()).toMatchObject({
      error: 'INVITATION_NOT_PENDING',
    })
  })

  it('quem fez diária pode receber convite de barbeiro: o mesmo vínculo vira fixo', async () => {
    const app = await makeApp()
    const { leo, ana, capital, ruleId } = await scenario(app)
    const gig = await inviteGig(app, ana, capital, ruleId)
    await call(app, leo, 'POST', `/invitations/${gig.id}/accept`, { closeConflicts: true })

    const barber = await call(app, ana, 'POST', `/barbershops/${capital}/invitations`, { email: 'leo@exemplo.com', kind: 'barber' })
    expect(barber.statusCode).toBe(201)
    const barberId = sentInvitationResponseSchema.parse(barber.json()).invitation.id
    expect((await call(app, leo, 'POST', `/invitations/${barberId}/accept`, {})).statusCode).toBe(200)

    const memberships = await db.barberMembership.findMany({ where: { barbershopId: capital } })
    expect(memberships).toEqual([expect.objectContaining({ kind: 'fixed', isActive: true })])
  })
})
