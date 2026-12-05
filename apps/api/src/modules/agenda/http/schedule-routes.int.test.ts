import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  barbershopResponseSchema,
  barbershopScheduleResponseSchema,
  myAppointmentsResponseSchema,
  recentBarbershopsResponseSchema,
  sentInvitationResponseSchema,
  serviceResponseSchema,
} from '@shavey/contracts'
import { buildApp } from '../../../app'
import { fixedClock, type Clock } from '../../../shared/clock'
import { createDb } from '../../../shared/db/prisma'
import { createBarbershopProfilesQuery, createBarbershopsModule, createBookingCatalog } from '../../barbearias'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from '../../identidade'
import { createNoticePublisher } from '../../avisos'
import { createCommissionLedger } from '../../comissoes'
import { createAgendaModule } from '../index'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)
// Domingo 29/11 à noite; 30/11 é segunda.
const sundayNight = fixedClock('2026-11-29T20:00:00-03:00')
const at = (time: string) => `2026-11-30T${time}:00-03:00`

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

type Person = { token: string; email: string }

/** Cria a barbearia com um serviço de 30 min, atendido pelo gerente ou por um barbeiro convidado. */
async function shopWithBarber(app: App, manager: Person, name: string, service: string, barber?: Person) {
  const managerToken = manager.token
  const created = await call(app, managerToken, 'POST', '/barbershops', {
    name,
    cep: '01310100',
    street: 'Avenida Paulista',
    number: '1578',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    alsoBarber: !barber,
  })
  const shopId = barbershopResponseSchema.parse(created.json()).barbershop.id
  const serviceId = serviceResponseSchema.parse(
    (await call(app, managerToken, 'POST', `/barbershops/${shopId}/services`, { name: service, priceCents: 5000, durationMinutes: 30 })).json(),
  ).service.id

  const atende = barber ?? manager
  if (barber) {
    const invitation = sentInvitationResponseSchema.parse(
      (await call(app, managerToken, 'POST', `/barbershops/${shopId}/invitations`, { email: barber.email, kind: 'barber' })).json(),
    ).invitation
    await call(app, barber.token, 'POST', `/invitations/${invitation.id}/accept`)
  }
  const membershipId = await membershipIdOf(shopId, atende.email)
  await call(app, managerToken, 'PUT', `/barbershops/${shopId}/memberships/${membershipId}/services/${serviceId}`, {})
  await call(app, atende.token, 'POST', `/memberships/${membershipId}/availability`, {
    weekday: 1,
    startMinute: 9 * 60,
    endMinute: 12 * 60,
    validFrom: '2026-11-01',
  })
  return { shopId, serviceId, membershipId }
}

const book = (app: App, token: string, shop: { shopId: string; serviceId: string; membershipId: string }, time: string) =>
  call(app, token, 'POST', `/barbershops/${shop.shopId}/appointments`, {
    serviceId: shop.serviceId,
    membershipId: shop.membershipId,
    startsAt: at(time),
    paymentMethod: 'on_site',
  })

/** CA9: Zé é barbeiro na Navalha (do Léo) e cliente na Capital (da Ana). Bia é cliente do Zé. */
async function scenario(app: App) {
  const leo = await signUp(app, 'Léo', 'leo@exemplo.com')
  const ze = await signUp(app, 'Zé', 'ze@exemplo.com')
  const navalha = await shopWithBarber(app, { token: leo, email: 'leo@exemplo.com' }, 'Navalha', 'Corte', {
    token: ze,
    email: 'ze@exemplo.com',
  })
  const ana = await signUp(app, 'Ana', 'ana@exemplo.com')
  const capital = await shopWithBarber(app, { token: ana, email: 'ana@exemplo.com' }, 'Capital', 'Barba')
  const bia = await signUp(app, 'Bia', 'bia@exemplo.com')

  expect((await book(app, ze, capital, '10:00')).statusCode).toBe(201)
  expect((await book(app, bia, navalha, '11:00')).statusCode).toBe(201)
  return { leo, ze, ana, bia, navalha, capital }
}

const mine = async (app: App, token: string, query = '') =>
  myAppointmentsResponseSchema.parse((await call(app, token, 'GET', `/me/appointments${query}`)).json()).appointments

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE schedule_closures, notices, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('Agenda (R4, R12, R15)', () => {
  it('CA9: Zé vê o que marcou na Capital como cliente e o que atende na Navalha como atendendo', async () => {
    const app = await makeApp()
    const { ze } = await scenario(app)

    const entries = await mine(app, ze)

    expect(entries.map((entry) => ({ role: entry.role, shop: entry.barbershop.name, service: entry.service.name }))).toEqual([
      { role: 'client', shop: 'Capital', service: 'Barba' },
      { role: 'barber', shop: 'Navalha', service: 'Corte' },
    ])
    expect(entries[1]).toMatchObject({ clientName: 'Bia', barber: { name: 'Zé' }, status: 'confirmed' })
  })

  it('"Meus agendamentos" traz só os de cliente', async () => {
    const app = await makeApp()
    const { ze } = await scenario(app)

    expect((await mine(app, ze, '?como=cliente')).map((entry) => entry.barbershop.name)).toEqual(['Capital'])
  })

  it('cliente só vê os próprios; barbeiro só os que atende', async () => {
    const app = await makeApp()
    const { bia, ana, leo } = await scenario(app)

    expect((await mine(app, bia)).map((entry) => [entry.role, entry.barbershop.name])).toEqual([['client', 'Navalha']])
    expect((await mine(app, ana)).map((entry) => [entry.role, entry.barbershop.name])).toEqual([['barber', 'Capital']])
    expect(await mine(app, leo)).toEqual([])
  })

  it('Recentes: barbearias onde o cliente agendou, da mais recente para a mais antiga', async () => {
    const app = await makeApp()
    const { bia, capital } = await scenario(app)
    // Agendado um minuto depois: as Recentes ordenam pelo "agendado em", que vem do relógio da aplicação.
    await book(await makeApp(fixedClock('2026-11-29T20:01:00-03:00')), bia, capital, '11:00')

    const recent = recentBarbershopsResponseSchema.parse((await call(app, bia, 'GET', '/me/recent-barbershops')).json())

    expect(recent.barbershops.map((shop) => shop.name)).toEqual(['Capital', 'Navalha'])
  })

  it('R15: o gerente vê a agenda da barbearia no dia; barbeiro e gerente de outra barbearia recebem 403', async () => {
    const app = await makeApp()
    const { leo, ze, ana, navalha } = await scenario(app)
    const url = `/barbershops/${navalha.shopId}/appointments?date=2026-11-30`

    const response = await call(app, leo, 'GET', url)

    expect(response.statusCode).toBe(200)
    const schedule = barbershopScheduleResponseSchema.parse(response.json())
    expect(schedule.appointments.map((entry) => [entry.clientName, entry.barber.name, entry.startsAt])).toEqual([
      ['Bia', 'Zé', '2026-11-30T14:00:00.000Z'],
    ])
    expect((await call(app, ze, 'GET', url)).statusCode).toBe(403)
    expect((await call(app, ana, 'GET', url)).statusCode).toBe(403)
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401)
  })
})
