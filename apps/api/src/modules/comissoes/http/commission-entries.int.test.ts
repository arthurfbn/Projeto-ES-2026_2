import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appointmentResponseSchema,
  barbershopResponseSchema,
  barberDashboardResponseSchema,
  managerDashboardResponseSchema,
  commissionEntryListResponseSchema,
  commissionRuleResponseSchema,
  sentInvitationResponseSchema,
  serviceResponseSchema,
} from '@shavey/contracts'
import { buildApp } from '../../../app'
import { fixedClock, type Clock } from '../../../shared/clock'
import { createDb } from '../../../shared/db/prisma'
import { createAgendaModule, createAttendanceCounts, createReviewRatings } from '../../agenda'
import { createNoticePublisher } from '../../avisos'
import {
  createBarbershopProfilesQuery,
  createBarbershopsModule,
  createBookingCatalog,
  createCommissionCatalog,
} from '../../barbearias'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from '../../identidade'
import { createPaymentTips } from '../../pagamentos'
import { createCommissionLedger, createCommissionsModule } from '../index'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)
/** Segunda, 30/11/2026, em São Paulo. */
const at = (time: string) => `2026-11-30T${time}:00-03:00`
// Regras e agendamentos feitos no domingo à noite, para segunda.
const sundayNight = fixedClock('2026-11-29T20:00:00-03:00')

async function makeApp(clock: Clock = sundayNight) {
  const identity = createIdentityModule({
    db,
    clock,
    profiles: createBarbershopProfilesQuery(db),
    authRateLimit: { max: 1000, timeWindow: '1 minute' },
  })
  const users = createUserDirectory(db)
  return buildApp({
    probe: { isUp: async () => true },
    errorReporter: { capture() {}, async flush() {} },
    version: 'test',
    modules: [
      identity,
      createBarbershopsModule({ db, clock, requireUser: identity.requireUser, users }),
      createAgendaModule({
        db,
        clock,
        requireUser: identity.requireUser,
        catalog: createBookingCatalog(db),
        users,
        commissions: createCommissionLedger(db),
        notices: createNoticePublisher(db),
      }),
      createCommissionsModule({
        db,
        clock,
        requireUser: identity.requireUser,
        catalog: createCommissionCatalog(db),
        users,
        tips: createPaymentTips(db),
        ratings: createReviewRatings(db),
        attendance: createAttendanceCounts(db),
      }),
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

const membershipIdOf = async (barbershopId: string, email: string) =>
  (await db.barberMembership.findFirstOrThrow({ where: { barbershopId, user: { email } } })).id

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

/**
 * Navalha: Léo (gerente que atende) e Bia (barbeira) fazem Corte (R$ 50) e Barba (R$ 30), segunda
 * das 09:00 às 12:00. Ana gerencia outra barbearia. Zé é o cliente, pagando no local.
 */
async function scenario() {
  const app = await makeApp()
  const leo = await signUp(app, 'Léo', 'leo@exemplo.com')
  const shopId = barbershopResponseSchema.parse((await call(app, leo, 'POST', '/barbershops', newShop('Navalha', true))).json())
    .barbershop.id
  const addService = async (name: string, priceCents: number) =>
    serviceResponseSchema.parse(
      (await call(app, leo, 'POST', `/barbershops/${shopId}/services`, { name, priceCents, durationMinutes: 30 })).json(),
    ).service.id
  const corte = await addService('Corte', 5000)
  const barba = await addService('Barba', 3000)

  const bia = await signUp(app, 'Bia', 'bia@exemplo.com')
  const invitation = sentInvitationResponseSchema.parse(
    (await call(app, leo, 'POST', `/barbershops/${shopId}/invitations`, { email: 'bia@exemplo.com', kind: 'barber' })).json(),
  ).invitation
  await call(app, bia, 'POST', `/invitations/${invitation.id}/accept`)

  const memberships = {
    leo: await membershipIdOf(shopId, 'leo@exemplo.com'),
    bia: await membershipIdOf(shopId, 'bia@exemplo.com'),
  }
  for (const [token, membershipId] of [[leo, memberships.leo], [bia, memberships.bia]] as const) {
    for (const serviceId of [corte, barba]) {
      await call(app, leo, 'PUT', `/barbershops/${shopId}/memberships/${membershipId}/services/${serviceId}`, {})
    }
    await call(app, token, 'POST', `/memberships/${membershipId}/availability`, {
      weekday: 1,
      startMinute: 9 * 60,
      endMinute: 12 * 60,
      validFrom: '2026-11-01',
    })
  }

  const ana = await signUp(app, 'Ana', 'ana@exemplo.com')
  await call(app, ana, 'POST', '/barbershops', newShop('Capital', false))
  const ze = await signUp(app, 'Zé', 'ze@exemplo.com')

  const book = async (membershipId: string, serviceId: string, time: string) =>
    appointmentResponseSchema.parse(
      (await call(app, ze, 'POST', `/barbershops/${shopId}/appointments`, {
        serviceId,
        membershipId,
        startsAt: at(time),
        paymentMethod: 'on_site',
      })).json(),
    ).appointment.id

  /** O gerente cadastra a regra e a ativa para o barbeiro a partir de hoje (domingo). */
  const activate = async (rule: object, membershipId: string) => {
    const created = commissionRuleResponseSchema.parse(
      (await call(app, leo, 'POST', `/barbershops/${shopId}/commission-rules`, rule)).json(),
    ).rule
    await call(app, leo, 'POST', `/barbershops/${shopId}/commission-rules/${created.id}/activations`, {
      membershipIds: [membershipId],
      startsOn: '2026-11-29',
    })
    // R18b: se desfavorece, vira proposta; aqui o barbeiro aceita (estes testes são do lançamento).
    const pending = await db.commissionActivation.findFirst({ where: { membershipId, ruleId: created.id, acceptance: 'pending' } })
    if (pending) {
      const token = membershipId === memberships.leo ? leo : bia
      await call(app, token, 'POST', `/me/commission-proposals/${pending.id}/accept`)
    }
    return created
  }

  return { app, shopId, leo, bia, ana, ze, corte, barba, memberships, book, activate }
}

/** Inicia 10 min antes e conclui 20 min depois do início, pagando no local. */
async function attend(token: string, appointmentId: string, time: string, payment: object) {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  const shift = (delta: number) => {
    const total = hours * 60 + minutes + delta
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  }
  const startApp = await makeApp(fixedClock(at(shift(-10))))
  expect((await call(startApp, token, 'POST', `/appointments/${appointmentId}/start`, {})).statusCode).toBe(200)
  const completeApp = await makeApp(fixedClock(at(shift(20))))
  expect((await call(completeApp, token, 'POST', `/appointments/${appointmentId}/complete`, payment)).statusCode).toBe(200)
}

const ownEntries = async (token: string, membershipId: string, query = '') => {
  const app = await makeApp(fixedClock(at('18:00')))
  return call(app, token, 'GET', `/memberships/${membershipId}/commission-entries${query}`)
}

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE reviews, commission_entries, commission_activations, commission_rules, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('lançamento de comissão ao concluir (R19, R20)', () => {
  it('CA14: Corte com regra do serviço (fixa R$ 15) e Barba com a geral (40%): R$ 15 e R$ 12', async () => {
    const { leo, corte, barba, memberships, book, activate } = await scenario()
    await activate({ name: 'Padrão 40%', kind: 'percentage', percentageBp: 4000 }, memberships.leo)
    await activate({ name: 'Corte fixo', kind: 'fixed', fixedCents: 1500, serviceId: corte }, memberships.leo)
    const corteAppointment = await book(memberships.leo, corte, '10:00')
    const barbaAppointment = await book(memberships.leo, barba, '10:30')

    await attend(leo, corteAppointment, '10:00', { method: 'pix', tipCents: 500 })
    await attend(leo, barbaAppointment, '10:30', { method: 'cash' })

    const entries = await db.commissionEntry.findMany({ orderBy: { createdAt: 'asc' } })
    expect(entries.map((entry) => [entry.appointmentId, entry.baseCents, entry.commissionCents])).toEqual([
      [corteAppointment, 5000, 1500],
      [barbaAppointment, 3000, 1200],
    ])
  })

  it('CA15: escalonada geral usa o faturamento do mês já lançado (40% até R$ 60, 50% acima)', async () => {
    const { leo, corte, barba, memberships, book, activate } = await scenario()
    await activate(
      {
        name: 'Escalonada',
        kind: 'tiered',
        tiers: [
          { upToCents: 6000, percentageBp: 4000 },
          { upToCents: null, percentageBp: 5000 },
        ],
      },
      memberships.leo,
    )
    const first = await book(memberships.leo, corte, '10:00')
    const second = await book(memberships.leo, barba, '10:30')

    await attend(leo, first, '10:00', { method: 'cash' })
    await attend(leo, second, '10:30', { method: 'cash' })

    // 1º: 0,40 × R$ 50 = R$ 20. 2º: o mês já tem R$ 50; 0,40 × R$ 10 + 0,50 × R$ 20 = R$ 14.
    const entries = await db.commissionEntry.findMany({ orderBy: { createdAt: 'asc' } })
    expect(entries.map((entry) => entry.commissionCents)).toEqual([2000, 1400])
  })

  it('CA16: barbeira sem regra ativada: lançamento de R$ 0 marcado "sem regra"', async () => {
    const { bia, corte, memberships, book } = await scenario()
    const appointment = await book(memberships.bia, corte, '10:00')

    await attend(bia, appointment, '10:00', { method: 'card' })

    const [entry] = await db.commissionEntry.findMany()
    expect(entry).toMatchObject({ baseCents: 5000, commissionCents: 0, ruleId: null, activationId: null })
  })

  it('um lançamento por atendimento: lançar de novo o mesmo atendimento não duplica', async () => {
    const { leo, shopId, corte, memberships, book } = await scenario()
    const appointment = await book(memberships.leo, corte, '10:00')
    await attend(leo, appointment, '10:00', { method: 'cash' })

    await createCommissionLedger(db).record({
      appointmentId: appointment,
      barbershopId: shopId,
      membershipId: memberships.leo,
      serviceId: corte,
      startsAt: new Date(at('10:00')),
      priceCents: 5000,
    })

    expect(await db.commissionEntry.count()).toBe(1)
  })
})

describe('lançamentos do mês (R21)', () => {
  it('CA17: o barbeiro vê cada lançamento e os totais de comissão e gorjeta; o gerente vê o mesmo na Equipe', async () => {
    const { leo, shopId, corte, barba, memberships, book, activate } = await scenario()
    await activate({ name: 'Padrão 40%', kind: 'percentage', percentageBp: 4000 }, memberships.leo)
    const corteAppointment = await book(memberships.leo, corte, '10:00')
    const barbaAppointment = await book(memberships.leo, barba, '10:30')
    await attend(leo, corteAppointment, '10:00', { method: 'pix', tipCents: 500 })
    await attend(leo, barbaAppointment, '10:30', { method: 'cash' })

    const own = await ownEntries(leo, memberships.leo)
    expect(own.statusCode).toBe(200)
    const body = commissionEntryListResponseSchema.parse(own.json())
    expect(body.month).toBe('2026-11')
    expect(body.entries).toHaveLength(2)
    expect(body.entries.find((entry) => entry.appointmentId === corteAppointment)).toMatchObject({
      attendedOn: '2026-11-30',
      service: { name: 'Corte' },
      baseCents: 5000,
      commissionCents: 2000,
      tipCents: 500,
      rule: { name: 'Padrão 40%' },
    })
    expect(body.totals).toEqual({ baseCents: 8000, commissionCents: 3200, tipCents: 500 })

    const app = await makeApp(fixedClock(at('18:00')))
    const asManager = await call(app, leo, 'GET', `/barbershops/${shopId}/memberships/${memberships.leo}/commission-entries?month=2026-11`)
    expect(commissionEntryListResponseSchema.parse(asManager.json()).totals).toEqual(body.totals)

    const otherMonth = commissionEntryListResponseSchema.parse((await ownEntries(leo, memberships.leo, '?month=2026-12')).json())
    expect(otherMonth).toEqual({ month: '2026-12', entries: [], totals: { baseCents: 0, commissionCents: 0, tipCents: 0 } })
  })

  it('"sem regra" aparece com a regra nula e valor zero', async () => {
    const { bia, corte, memberships, book } = await scenario()
    const appointment = await book(memberships.bia, corte, '10:00')
    await attend(bia, appointment, '10:00', { method: 'cash', tipCents: 300 })

    const body = commissionEntryListResponseSchema.parse((await ownEntries(bia, memberships.bia)).json())
    expect(body.entries).toEqual([expect.objectContaining({ rule: null, commissionCents: 0, tipCents: 300 })])
  })

  it('autorização: outro barbeiro recebe 404 na rota do vínculo; gerente de outra barbearia recebe 403; mês inválido, 400', async () => {
    const { leo, bia, ana, shopId, memberships } = await scenario()

    expect((await ownEntries(bia, memberships.leo)).statusCode).toBe(404)
    expect((await ownEntries(leo, memberships.leo, '?month=2026-13')).statusCode).toBe(400)

    const app = await makeApp(fixedClock(at('18:00')))
    const fromOtherShop = await call(app, ana, 'GET', `/barbershops/${shopId}/memberships/${memberships.leo}/commission-entries`)
    expect(fromOtherShop.statusCode).toBe(403)
    const fromBarber = await call(app, bia, 'GET', `/barbershops/${shopId}/memberships/${memberships.leo}/commission-entries`)
    expect(fromBarber.statusCode).toBe(403)
  })
})

describe('painel do barbeiro (R20)', () => {
  const dashboard = async (token: string, query = '') =>
    call(await makeApp(fixedClock(at('18:00'))), token, 'GET', `/me/dashboard${query}`)

  it('CA14: 3 Cortes de R$ 50 a 40%, gorjeta de R$ 5 em um; média e serviço mais bem avaliado', async () => {
    const { leo, ze, corte, memberships, book, activate } = await scenario()
    await activate({ name: 'Padrão 40%', kind: 'percentage', percentageBp: 4000 }, memberships.leo)
    const first = await book(memberships.leo, corte, '09:00')
    const second = await book(memberships.leo, corte, '10:00')
    const third = await book(memberships.leo, corte, '11:00')
    await attend(leo, first, '09:00', { method: 'cash' })
    await attend(leo, second, '10:00', { method: 'pix', tipCents: 500 })
    await attend(leo, third, '11:00', { method: 'card' })
    const app = await makeApp(fixedClock(at('18:00')))
    await call(app, ze, 'POST', `/appointments/${first}/review`, { rating: 5 })
    await call(app, ze, 'POST', `/appointments/${second}/review`, { rating: 4 })

    const response = await dashboard(leo)

    expect(response.statusCode).toBe(200)
    const body = barberDashboardResponseSchema.parse(response.json())
    expect(body).toMatchObject({ from: '2026-11-01', to: '2026-11-30', barbershopId: null })
    expect(body.totals).toEqual({
      revenueCents: 15000,
      commissionCents: 6000,
      tipCents: 500,
      completedCount: 3,
      marginBp: 4000,
      averageTicketCents: 5000,
      averageRating: 4.5,
      reviewCount: 2,
    })
    expect(body.topServices).toEqual([
      { service: { id: corte, name: 'Corte' }, barbershop: { id: expect.any(String), name: 'Navalha' }, averageRating: 4.5, reviewCount: 2 },
    ])
  })

  it('só os dados de quem pede: a Bia, sem atendimentos, vê zeros', async () => {
    const { leo, bia, corte, memberships, book, activate } = await scenario()
    await activate({ name: 'Padrão 40%', kind: 'percentage', percentageBp: 4000 }, memberships.leo)
    await attend(leo, await book(memberships.leo, corte, '09:00'), '09:00', { method: 'cash' })

    const body = barberDashboardResponseSchema.parse((await dashboard(bia)).json())

    expect(body.totals).toMatchObject({ revenueCents: 0, completedCount: 0, marginBp: null, averageTicketCents: null })
  })

  it('filtros: período fora dos atendimentos zera; barbearia onde não atende, 404; período invertido, 400', async () => {
    const { leo, ana, shopId, corte, memberships, book } = await scenario()
    await attend(leo, await book(memberships.leo, corte, '09:00'), '09:00', { method: 'cash' })
    const capital = (await db.barbershop.findFirstOrThrow({ where: { name: 'Capital' } })).id

    const ofShop = barberDashboardResponseSchema.parse((await dashboard(leo, `?barbershopId=${shopId}`)).json())
    expect(ofShop).toMatchObject({ barbershopId: shopId, totals: { completedCount: 1 } })
    const december = barberDashboardResponseSchema.parse((await dashboard(leo, '?from=2026-12-01&to=2026-12-31')).json())
    expect(december.totals.completedCount).toBe(0)

    expect((await dashboard(leo, `?barbershopId=${capital}`)).statusCode).toBe(404)
    expect((await dashboard(ana, `?barbershopId=${shopId}`)).statusCode).toBe(404)
    expect((await dashboard(leo, '?from=2026-11-30&to=2026-11-01')).statusCode).toBe(400)
  })
})

describe('painel do gerente (R21)', () => {
  const managerDashboard = async (token: string, query = '') =>
    call(await makeApp(fixedClock(at('18:00'))), token, 'GET', `/me/manager-dashboard${query}`)

  it('CA15: faturamento e comissão de cada barbeiro, resultado, margem, cancelamentos e não comparecimentos', async () => {
    const { leo, bia, shopId, corte, barba, memberships, book, activate } = await scenario()
    await activate({ name: 'Padrão 40%', kind: 'percentage', percentageBp: 4000 }, memberships.leo)
    await attend(leo, await book(memberships.leo, corte, '09:00'), '09:00', { method: 'cash' })
    await attend(leo, await book(memberships.leo, corte, '10:00'), '10:00', { method: 'cash' })
    await attend(bia, await book(memberships.bia, barba, '10:00'), '10:00', { method: 'cash' })
    const noShow = await book(memberships.bia, corte, '11:00')
    await call(await makeApp(fixedClock(at('11:05'))), bia, 'POST', `/appointments/${noShow}/no-show`, {})
    const cancelled = await book(memberships.leo, corte, '11:00')
    await call(await makeApp(fixedClock(at('10:30'))), leo, 'POST', `/appointments/${cancelled}/cancel`)

    const response = await managerDashboard(leo, `?barbershopId=${shopId}`)

    expect(response.statusCode).toBe(200)
    const body = managerDashboardResponseSchema.parse(response.json())
    expect(body.totals).toEqual({
      revenueCents: 13000,
      commissionCents: 4000,
      resultCents: 9000,
      // 9000 / 13000 = 69,23%.
      marginBp: 6923,
      completedCount: 3,
      cancelledCount: 1,
      noShowCount: 1,
    })
    expect(body.barbers.map((barber) => [barber.name, barber.revenueCents, barber.commissionCents, barber.completedCount])).toEqual([
      ['Léo', 10000, 4000, 2],
      ['Bia', 3000, 0, 1],
    ])
    expect(body.barbershops).toEqual([{ id: shopId, name: 'Navalha' }])
  })

  it('geral soma as barbearias que ele gerencia; sem barbearia pedida, o geral', async () => {
    const { leo, corte, memberships, book } = await scenario()
    await attend(leo, await book(memberships.leo, corte, '09:00'), '09:00', { method: 'cash' })

    const body = managerDashboardResponseSchema.parse((await managerDashboard(leo)).json())

    expect(body).toMatchObject({ barbershopId: null, from: '2026-11-01', to: '2026-11-30', totals: { revenueCents: 5000 } })
  })

  it('CA15: quem não é gerente da barbearia recebe 403; o geral de outro gerente não traz esta barbearia', async () => {
    const { bia, ana, shopId, leo, corte, memberships, book } = await scenario()
    await attend(leo, await book(memberships.leo, corte, '09:00'), '09:00', { method: 'cash' })

    expect((await managerDashboard(bia, `?barbershopId=${shopId}`)).statusCode).toBe(403)
    expect((await managerDashboard(bia)).statusCode).toBe(403)
    expect((await managerDashboard(ana, `?barbershopId=${shopId}`)).statusCode).toBe(403)

    const anaGeneral = managerDashboardResponseSchema.parse((await managerDashboard(ana)).json())
    expect(anaGeneral.totals.revenueCents).toBe(0)
    expect(anaGeneral.barbershops.map((shop) => shop.name)).toEqual(['Capital'])
  })
})
