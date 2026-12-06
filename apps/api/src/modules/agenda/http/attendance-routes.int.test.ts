import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appointmentResponseSchema,
  attendanceResponseSchema,
  barbershopResponseSchema,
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
const at = (time: string) => `2026-11-30T${time}:00-03:00`
// Agendamentos feitos no domingo à noite, para segunda (30/11).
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

const monday = (startHour: number, endHour: number) => ({
  weekday: 1,
  startMinute: startHour * 60,
  endMinute: endHour * 60,
  validFrom: '2026-11-01',
})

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
 * Navalha: Léo (gerente que atende) e Bia (barbeira convidada) fazem Corte de 30 min por R$ 50.
 * Zé agenda com o Léo às 10:00 e com a Bia às 10:30, pagando no local. Ana gerencia outra barbearia.
 */
async function scenario() {
  const app = await makeApp()
  const leo = await signUp(app, 'Léo', 'leo@exemplo.com')
  const shopId = barbershopResponseSchema.parse((await call(app, leo, 'POST', '/barbershops', newShop('Navalha', true))).json())
    .barbershop.id
  const serviceId = serviceResponseSchema.parse(
    (await call(app, leo, 'POST', `/barbershops/${shopId}/services`, { name: 'Corte', priceCents: 5000, durationMinutes: 30 })).json(),
  ).service.id

  const bia = await signUp(app, 'Bia', 'bia@exemplo.com')
  const invitation = sentInvitationResponseSchema.parse(
    (await call(app, leo, 'POST', `/barbershops/${shopId}/invitations`, { email: 'bia@exemplo.com', kind: 'barber' })).json(),
  ).invitation
  await call(app, bia, 'POST', `/invitations/${invitation.id}/accept`)

  for (const [token, email] of [[leo, 'leo@exemplo.com'], [bia, 'bia@exemplo.com']] as const) {
    const membershipId = await membershipIdOf(shopId, email)
    await call(app, leo, 'PUT', `/barbershops/${shopId}/memberships/${membershipId}/services/${serviceId}`, {})
    await call(app, token, 'POST', `/memberships/${membershipId}/availability`, monday(9, 12))
  }

  const ana = await signUp(app, 'Ana', 'ana@exemplo.com')
  await call(app, ana, 'POST', '/barbershops', newShop('Capital', false))

  const ze = await signUp(app, 'Zé', 'ze@exemplo.com')
  const book = async (email: string, time: string) =>
    appointmentResponseSchema.parse(
      (await call(app, ze, 'POST', `/barbershops/${shopId}/appointments`, {
        serviceId,
        membershipId: await membershipIdOf(shopId, email),
        startsAt: at(time),
        paymentMethod: 'on_site',
      })).json(),
    ).appointment.id

  return { leo, bia, ana, ze, withLeo: await book('leo@exemplo.com', '10:00'), withBia: await book('bia@exemplo.com', '10:30') }
}

const act = async (time: string, token: string, appointmentId: string, action: 'start' | 'no-show' | 'complete', body?: unknown) =>
  call(await makeApp(fixedClock(at(time))), token, 'POST', `/appointments/${appointmentId}/${action}`, body ?? {})

const statusOf = async (appointmentId: string) => (await db.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE schedule_closures, notices, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('atendimento (R13, R14)', () => {
  it('CA10: o barbeiro inicia às 09:40 e recebe erro; às 09:45 o agendamento fica em atendimento', async () => {
    const { leo, withLeo } = await scenario()

    const early = await act('09:40', leo, withLeo, 'start')
    expect(early.statusCode).toBe(409)
    expect(early.json()).toMatchObject({ error: 'TOO_EARLY_TO_START' })
    expect(await statusOf(withLeo)).toBe('confirmed')

    const started = await act('09:45', leo, withLeo, 'start')
    expect(started.statusCode).toBe(200)
    expect(attendanceResponseSchema.parse(started.json()).appointment).toEqual({ id: withLeo, status: 'in_progress' })
    expect(await statusOf(withLeo)).toBe('in_progress')
  })

  it('CA10: não compareceu antes das 10:00 dá erro; a partir das 10:00 vale', async () => {
    const { leo, withLeo } = await scenario()

    expect((await act('09:59', leo, withLeo, 'no-show')).json()).toMatchObject({ error: 'TOO_EARLY_FOR_NO_SHOW' })
    expect((await act('10:00', leo, withLeo, 'no-show')).statusCode).toBe(200)
    expect(await statusOf(withLeo)).toBe('no_show')
  })

  it('CA11: sem a forma, não conclui; com Pix e gorjeta de R$ 5, conclui e registra preço congelado + gorjeta', async () => {
    const { leo, withLeo } = await scenario()
    await act('09:50', leo, withLeo, 'start')

    const missing = await act('10:30', leo, withLeo, 'complete')
    expect(missing.statusCode).toBe(400)
    expect(missing.json()).toMatchObject({ error: 'PAYMENT_METHOD_REQUIRED' })
    expect(await statusOf(withLeo)).toBe('in_progress')

    const done = await act('10:30', leo, withLeo, 'complete', { method: 'pix', tipCents: 500 })
    expect(done.statusCode).toBe(200)
    expect(await statusOf(withLeo)).toBe('completed')
    const payments = await db.payment.findMany({ where: { appointmentId: withLeo } })
    expect(payments).toEqual([
      expect.objectContaining({
        provider: 'manual',
        onSiteMethod: 'pix',
        amountCents: 5000,
        tipCents: 500,
        status: 'paid',
        paidAt: new Date(at('10:30')),
        recordedByUserId: (await db.user.findUniqueOrThrow({ where: { email: 'leo@exemplo.com' } })).id,
      }),
    ])
  })

  it('concluir de novo dá erro e não duplica o pagamento', async () => {
    const { leo, withLeo } = await scenario()
    await act('09:50', leo, withLeo, 'start')
    await act('10:30', leo, withLeo, 'complete', { method: 'cash' })

    const again = await act('10:31', leo, withLeo, 'complete', { method: 'cash' })

    expect(again.statusCode).toBe(409)
    expect(await db.payment.count({ where: { appointmentId: withLeo } })).toBe(1)
  })

  it('o gerente da barbearia age no agendamento de outro barbeiro dela', async () => {
    const { leo, withBia } = await scenario()

    expect((await act('10:20', leo, withBia, 'start')).statusCode).toBe(200)
    expect(await statusOf(withBia)).toBe('in_progress')
  })

  it('cliente, outro barbeiro e gerente de outra barbearia recebem 404; nada muda', async () => {
    const { ze, bia, ana, withLeo } = await scenario()

    for (const token of [ze, bia, ana]) {
      const response = await act('09:50', token, withLeo, 'start')
      expect(response.statusCode).toBe(404)
      expect(response.json()).toMatchObject({ error: 'APPOINTMENT_NOT_FOUND' })
    }
    expect(await statusOf(withLeo)).toBe('confirmed')
  })
})
