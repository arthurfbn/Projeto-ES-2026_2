import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appointmentResponseSchema,
  barbershopResponseSchema,
  cancellationPreviewResponseSchema,
  createClosureResponseSchema,
  myAppointmentsResponseSchema,
  noticeListResponseSchema,
  rescheduleResponseSchema,
  serviceResponseSchema,
  slotsResponseSchema,
} from '@shavey/contracts'
import { buildApp } from '../../../app'
import { fixedClock } from '../../../shared/clock'
import { createDb } from '../../../shared/db/prisma'
import { createNoticePublisher, createNoticesModule } from '../../avisos'
import { createBarbershopProfilesQuery, createBarbershopsModule, createBookingCatalog } from '../../barbearias'
import { createCommissionLedger } from '../../comissoes'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from '../../identidade'
import { createAgendaModule } from '../index'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)

/** Segunda 07/12; Léo atende das 09:00 às 18:00. */
const at = (time: string, date = '2026-12-07') => `${date}T${time}:00-03:00`
const utc = (time: string) => new Date(at(time)).toISOString()

async function makeApp(now: string) {
  const clock = fixedClock(now)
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

/** Navalha: Léo (gerente que atende) faz Corte de 30 min por R$ 50. Zé agenda com ele às 10:00. */
async function scenario(bookedAt = at('20:00', '2026-12-03')) {
  const app = await makeApp(at('09:00', '2026-12-01'))
  const leo = await signUp(app, 'Léo', 'leo@exemplo.com')
  const shopId = barbershopResponseSchema.parse(
    (await call(app, leo, 'POST', '/barbershops', {
      name: 'Navalha',
      cep: '01310100',
      street: 'Avenida Paulista',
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
  await call(app, leo, 'POST', `/memberships/${membershipId}/availability`, { weekday: 1, startMinute: 540, endMinute: 1080, validFrom: '2026-11-01' })

  const ze = await signUp(app, 'Zé', 'ze@exemplo.com')
  const bia = await signUp(app, 'Bia', 'bia@exemplo.com')
  const book = async (token: string, time: string, now = bookedAt) =>
    call(await makeApp(now), token, 'POST', `/barbershops/${shopId}/appointments`, {
      serviceId,
      membershipId,
      startsAt: at(time),
      paymentMethod: 'on_site',
    })
  const id = appointmentResponseSchema.parse((await book(ze, '10:00')).json()).appointment.id
  const freeStarts = async (now: string) =>
    slotsResponseSchema
      .parse((await call(await makeApp(now), bia, 'GET', `/barbershops/${shopId}/services/${serviceId}/slots?date=2026-12-07`)).json())
      .slots.map((slot) => slot.startsAt)
  return { leo, ze, bia, id, book, freeStarts }
}

const post = async (now: string, token: string, url: string, body?: unknown) => call(await makeApp(now), token, 'POST', url, body ?? {})

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE schedule_closures, notices, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('remarcação pelo cliente (spec 004, R14, R16)', () => {
  it('CA10: às 09:10 dá erro; às 08:50 passa para 15:00 com o mesmo preço e duração', async () => {
    const { ze, id } = await scenario()

    const late = await post(at('09:10'), ze, `/appointments/${id}/reschedule`, { startsAt: at('15:00') })
    expect(late.statusCode).toBe(409)
    expect(late.json()).toMatchObject({ error: 'TOO_LATE_TO_RESCHEDULE' })

    const response = await post(at('08:50'), ze, `/appointments/${id}/reschedule`, { startsAt: at('15:00') })
    expect(response.statusCode).toBe(200)
    expect(rescheduleResponseSchema.parse(response.json()).appointment).toEqual({
      id,
      startsAt: utc('15:00'),
      endsAt: utc('15:30'),
      proposal: null,
    })
    expect(await db.appointment.findUniqueOrThrow({ where: { id } })).toMatchObject({
      priceCents: 5000,
      durationMinutes: 30,
      status: 'confirmed',
      // R16: a remarcação do próprio cliente não muda a base da antecedência.
      rescheduledAt: null,
    })
  })

  it('R16: remarcar para perto do horário e cancelar não melhora a faixa (base continua o agendamento)', async () => {
    const { ze, id } = await scenario()
    // Agendado com 3 dias de antecedência e remarcado no mesmo dia para 15:00.
    await post(at('08:50'), ze, `/appointments/${id}/reschedule`, { startsAt: at('15:00') })

    const preview = cancellationPreviewResponseSchema.parse(
      (await call(await makeApp(at('13:00')), ze, 'GET', `/appointments/${id}/cancellation`)).json(),
    )

    // 2h antes de um agendamento feito com mais de 24h de antecedência: 25%, não 100%.
    expect(preview.cancellation.refundablePercentage).toBe(25)
  })

  it('R16: aceitar a proposta do barbeiro vira a nova base da antecedência', async () => {
    const { leo, ze, id } = await scenario()
    await post(at('20:00', '2026-12-06'), leo, `/appointments/${id}/reschedule-proposal`, { startsAt: at('16:00') })
    await post(at('08:00'), ze, `/appointments/${id}/reschedule-proposal/accept`)

    const preview = cancellationPreviewResponseSchema.parse(
      (await call(await makeApp(at('13:00')), ze, 'GET', `/appointments/${id}/cancellation`)).json(),
    )

    // Aceito às 08:00 para 16:00 (menos de 24h) e cancelando 3h antes: 100%.
    expect(preview.cancellation.refundablePercentage).toBe(100)
  })

  it('pode remarcar para 15 minutos depois (o próprio agendamento não ocupa o horário novo)', async () => {
    const { ze, id } = await scenario()

    const response = await post(at('08:00'), ze, `/appointments/${id}/reschedule`, { startsAt: at('10:15') })

    expect(response.statusCode).toBe(200)
  })

  it('horário ocupado por outro cliente dá erro', async () => {
    const { ze, bia, id, book } = await scenario()
    await book(bia, '15:00')

    const response = await post(at('08:00'), ze, `/appointments/${id}/reschedule`, { startsAt: at('15:00') })

    expect(response.statusCode).toBe(409)
    expect(response.json()).toMatchObject({ error: 'SLOT_NOT_AVAILABLE' })
  })
})

describe('proposta de remarcação do barbeiro (spec 004, R15)', () => {
  it('CA11: pendente, 16:00 fica reservado e 10:00 continua valendo; aceitar passa para 16:00', async () => {
    const { leo, ze, bia, id, book, freeStarts } = await scenario()

    const proposed = await post(at('20:00', '2026-12-06'), leo, `/appointments/${id}/reschedule-proposal`, { startsAt: at('16:00') })
    expect(proposed.statusCode).toBe(200)
    expect(rescheduleResponseSchema.parse(proposed.json()).appointment).toMatchObject({
      startsAt: utc('10:00'),
      proposal: { startsAt: utc('16:00'), endsAt: utc('16:30') },
    })

    const free = await freeStarts(at('21:00', '2026-12-06'))
    expect(free).not.toContain(utc('16:00'))
    expect(free).not.toContain(utc('10:00'))
    expect((await book(bia, '16:00', at('21:00', '2026-12-06'))).statusCode).toBe(409)

    const mine = myAppointmentsResponseSchema.parse((await call(await makeApp(at('21:00', '2026-12-06')), ze, 'GET', '/me/appointments')).json())
    expect(mine.appointments[0]?.proposal).toEqual({ startsAt: utc('16:00'), endsAt: utc('16:30') })

    const accepted = await post(at('08:00'), ze, `/appointments/${id}/reschedule-proposal/accept`)
    expect(rescheduleResponseSchema.parse(accepted.json()).appointment).toMatchObject({ startsAt: utc('16:00'), proposal: null })
    expect(await freeStarts(at('08:01'))).toContain(utc('10:00'))
  })

  it('o cliente recebe um aviso da proposta, com o prazo para responder', async () => {
    const { leo, ze, id } = await scenario()

    await post(at('20:00', '2026-12-06'), leo, `/appointments/${id}/reschedule-proposal`, { startsAt: at('16:00') })

    const notices = noticeListResponseSchema.parse((await call(await makeApp(at('20:01', '2026-12-06')), ze, 'GET', '/me/notices')).json())
    expect(notices.unreadCount).toBe(1)
    expect(notices.notices[0]).toMatchObject({ kind: 'reschedule_proposed', appointmentId: id })
    expect(notices.notices[0]?.message).toMatch(/^Léo propôs mudar Corte na Navalha de .*10:00 para .*16:00\. Responda na Agenda até .*10:00\.$/)
  })

  it('proposta para antes do original cai quando chega o horário proposto', async () => {
    const { leo, ze, id, freeStarts } = await scenario()
    await post(at('20:00', '2026-12-06'), leo, `/appointments/${id}/reschedule-proposal`, { startsAt: at('09:00') })

    const tooLate = await post(at('09:30'), ze, `/appointments/${id}/reschedule-proposal/accept`)

    expect(tooLate.statusCode).toBe(409)
    expect(tooLate.json()).toMatchObject({ error: 'NO_PENDING_PROPOSAL' })
    await freeStarts(at('09:30'))
    expect((await db.appointment.findUniqueOrThrow({ where: { id } })).proposedStartsAt).toBeNull()
  })

  it('fechar a agenda no horário proposto derruba a proposta; o agendamento fica no original', async () => {
    const { leo, ze, id } = await scenario()
    await post(at('20:00', '2026-12-06'), leo, `/appointments/${id}/reschedule-proposal`, { startsAt: at('16:00') })

    const closed = await post(at('20:30', '2026-12-06'), leo, '/me/schedule-closures', { startsAt: at('15:00'), endsAt: at('18:00') })

    expect(createClosureResponseSchema.parse(closed.json())).toMatchObject({ cancelledCount: 0 })
    const accept = await post(at('08:00'), ze, `/appointments/${id}/reschedule-proposal/accept`)
    expect(accept.json()).toMatchObject({ error: 'NO_PENDING_PROPOSAL' })
    expect(await db.appointment.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'confirmed',
      startsAt: new Date(at('10:00')),
      proposedStartsAt: null,
    })
  })

  it('CA11: recusar mantém 10:00 e libera 16:00', async () => {
    const { leo, ze, id, freeStarts } = await scenario()
    await post(at('20:00', '2026-12-06'), leo, `/appointments/${id}/reschedule-proposal`, { startsAt: at('16:00') })

    const declined = await post(at('08:00'), ze, `/appointments/${id}/reschedule-proposal/decline`)

    expect(rescheduleResponseSchema.parse(declined.json()).appointment).toMatchObject({ startsAt: utc('10:00'), proposal: null })
    expect(await freeStarts(at('08:01'))).toContain(utc('16:00'))
  })

  it('CA11: sem resposta até 10:00, a proposta cai e 16:00 volta a ficar livre', async () => {
    const { leo, ze, id, freeStarts } = await scenario()
    await post(at('20:00', '2026-12-06'), leo, `/appointments/${id}/reschedule-proposal`, { startsAt: at('16:00') })

    const tooLate = await post(at('10:00'), ze, `/appointments/${id}/reschedule-proposal/accept`)
    expect(tooLate.statusCode).toBe(409)
    expect(tooLate.json()).toMatchObject({ error: 'NO_PENDING_PROPOSAL' })
    expect(await freeStarts(at('10:00'))).toContain(utc('16:00'))
    expect((await db.appointment.findUniqueOrThrow({ where: { id } })).proposedStartsAt).toBeNull()
  })

  it('só o cliente remarca e responde, só o barbeiro propõe; os outros recebem 404', async () => {
    const { leo, ze, bia, id } = await scenario()
    const now = at('20:00', '2026-12-06')

    expect((await post(now, bia, `/appointments/${id}/reschedule`, { startsAt: at('15:00') })).statusCode).toBe(404)
    expect((await post(now, leo, `/appointments/${id}/reschedule`, { startsAt: at('15:00') })).statusCode).toBe(404)
    expect((await post(now, ze, `/appointments/${id}/reschedule-proposal`, { startsAt: at('15:00') })).statusCode).toBe(404)
    expect((await post(now, bia, `/appointments/${id}/reschedule-proposal/accept`)).statusCode).toBe(404)
    expect((await db.appointment.findUniqueOrThrow({ where: { id } })).startsAt).toEqual(new Date(at('10:00')))
  })
})
