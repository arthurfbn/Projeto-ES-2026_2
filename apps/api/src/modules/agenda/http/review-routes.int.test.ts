import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appointmentResponseSchema,
  barbershopResponseSchema,
  myAppointmentsResponseSchema,
  serviceResponseSchema,
} from '@shavey/contracts'
import { buildApp } from '../../../app'
import { fixedClock, type Clock } from '../../../shared/clock'
import { createDb } from '../../../shared/db/prisma'
import { createBarbershopProfilesQuery, createBarbershopsModule, createBookingCatalog } from '../../barbearias'
import { createNoticePublisher } from '../../avisos'
import { createCommissionLedger } from '../../comissoes'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from '../../identidade'
import { createAgendaModule } from '../index'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)
/** Segunda, 30/11/2026, em São Paulo. */
const at = (time: string) => `2026-11-30T${time}:00-03:00`
// Agendamentos feitos no domingo à noite, para segunda.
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
        notices: createNoticePublisher(db),
        commissions: createCommissionLedger(db),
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

/**
 * Navalha: Léo (gerente que atende) faz Corte de 30 min por R$ 50, segunda das 09:00 às 12:00.
 * Zé agenda às 10:00 e às 11:00, pagando no local; Ana é outra cliente.
 */
async function scenario() {
  const app = await makeApp()
  const leo = await signUp(app, 'Léo', 'leo@exemplo.com')
  const shopId = barbershopResponseSchema.parse(
    (await call(app, leo, 'POST', '/barbershops', {
      name: 'Navalha',
      cep: '01310100',
      addressLine: 'Avenida Paulista',
      number: '1578',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
      alsoBarber: true,
    })).json(),
  ).barbershop.id
  const serviceId = serviceResponseSchema.parse(
    (await call(app, leo, 'POST', `/barbershops/${shopId}/services`, { name: 'Corte', priceCents: 5000, durationMinutes: 30 })).json(),
  ).service.id
  const membershipId = (await db.barberMembership.findFirstOrThrow({ where: { barbershopId: shopId } })).id
  await call(app, leo, 'PUT', `/barbershops/${shopId}/memberships/${membershipId}/services/${serviceId}`, {})
  await call(app, leo, 'POST', `/memberships/${membershipId}/availability`, {
    weekday: 1,
    startMinute: 9 * 60,
    endMinute: 12 * 60,
    validFrom: '2026-11-01',
  })

  const ze = await signUp(app, 'Zé', 'ze@exemplo.com')
  const ana = await signUp(app, 'Ana', 'ana@exemplo.com')
  const book = async (time: string) =>
    appointmentResponseSchema.parse(
      (await call(app, ze, 'POST', `/barbershops/${shopId}/appointments`, {
        serviceId,
        membershipId,
        startsAt: at(time),
        paymentMethod: 'on_site',
      })).json(),
    ).appointment.id

  const completed = await book('10:00')
  const notAttended = await book('11:00')
  // Léo atende o das 10:00: inicia 09:50 e conclui 10:30, pago no local.
  await call(await makeApp(fixedClock(at('09:50'))), leo, 'POST', `/appointments/${completed}/start`, {})
  await call(await makeApp(fixedClock(at('10:30'))), leo, 'POST', `/appointments/${completed}/complete`, { method: 'cash' })

  return { leo, ze, ana, completed, notAttended }
}

/** Terça, 01/12: o atendimento de segunda já não aparece em "Próximos". */
const tuesday = () => makeApp(fixedClock('2026-12-01T09:00:00-03:00'))
const review = async (token: string, appointmentId: string, body: unknown) =>
  call(await tuesday(), token, 'POST', `/appointments/${appointmentId}/review`, body)

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE reviews, commission_entries, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('avaliação do atendimento (R19)', () => {
  it('CA13: o cliente avalia o concluído com 4 e comentário; avaliar de novo dá erro', async () => {
    const { ze, completed } = await scenario()

    const first = await review(ze, completed, { rating: 4, comment: 'Corte caprichado.' })
    expect(first.statusCode).toBe(201)
    expect(first.json()).toEqual({ review: { rating: 4, comment: 'Corte caprichado.' } })

    const again = await review(ze, completed, { rating: 5 })
    expect(again.statusCode).toBe(409)
    expect(again.json()).toMatchObject({ error: 'ALREADY_REVIEWED' })
    expect(await db.review.findMany({ select: { rating: true } })).toEqual([{ rating: 4 }])
  })

  it('CA13: agendamento não concluído não é avaliado', async () => {
    const { ze, notAttended } = await scenario()

    const response = await review(ze, notAttended, { rating: 4 })

    expect(response.statusCode).toBe(409)
    expect(response.json()).toMatchObject({ error: 'NOT_COMPLETED' })
  })

  it('CA13: outro cliente e o próprio barbeiro recebem 404; nada é gravado', async () => {
    const { leo, ana, completed } = await scenario()

    expect((await review(ana, completed, { rating: 1 })).statusCode).toBe(404)
    expect((await review(leo, completed, { rating: 5 })).statusCode).toBe(404)
    expect(await db.review.count()).toBe(0)
  })

  it('nota fora de 1 a 5 volta com erro no campo, sem gravar', async () => {
    const { ze, completed } = await scenario()

    const response = await review(ze, completed, { rating: 6 })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ fields: { rating: expect.any(String) } })
    expect(await db.review.count()).toBe(0)
  })
})

describe('Agenda: anteriores com a avaliação (R12, R19; decisão de 04/12)', () => {
  it('no dia seguinte, o concluído sai de "Próximos" e aparece em "Anteriores", com a nota depois de avaliado', async () => {
    const { ze, completed, notAttended } = await scenario()
    const app = await tuesday()
    const list = async (query: string) =>
      myAppointmentsResponseSchema.parse((await call(app, ze, 'GET', `/me/appointments${query}`)).json()).appointments

    expect(await list('?como=cliente')).toEqual([])

    const before = await list('?como=cliente&quando=anteriores')
    expect(before.map((appointment) => appointment.id)).toEqual([notAttended, completed])
    expect(before.find((appointment) => appointment.id === completed)).toMatchObject({ status: 'completed', review: null })

    await review(ze, completed, { rating: 5, comment: 'Voltarei.' })

    const after = await list('?como=cliente&quando=anteriores')
    expect(after.find((appointment) => appointment.id === completed)?.review).toEqual({ rating: 5, comment: 'Voltarei.' })
  })

  it('o barbeiro também vê os anteriores que atendeu', async () => {
    const { leo, completed } = await scenario()

    const response = await call(await tuesday(), leo, 'GET', '/me/appointments?quando=anteriores')

    const { appointments } = myAppointmentsResponseSchema.parse(response.json())
    expect(appointments.find((appointment) => appointment.id === completed)).toMatchObject({ role: 'barber' })
  })
})
