import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appointmentResponseSchema,
  barbershopResponseSchema,
  cancelAppointmentResponseSchema,
  cancellationPreviewResponseSchema,
  noticeListResponseSchema,
  sentInvitationResponseSchema,
  serviceResponseSchema,
} from '@shavey/contracts'
import { buildApp } from '../../../app'
import { fixedClock } from '../../../shared/clock'
import { createDb } from '../../../shared/db/prisma'
import { createNoticePublisher, createNoticesModule } from '../../avisos'
import { createBarbershopProfilesQuery, createBarbershopsModule, createBookingCatalog } from '../../barbearias'
import { createCommissionLedger } from '../../comissoes'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from '../../identidade'
import { createAgendaModule, type CancellationSettlement } from '../index'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)

/** Segunda 07/12; a Navalha atende seg 09:00–12:00. */
const at = (time: string, date = '2026-12-07') => `${date}T${time}:00-03:00`
/** Acertos pedidos à porta de pagamentos (#64), para conferir o que o cancelamento manda. */
let settled: Parameters<CancellationSettlement['settle']>[0][] = []
/** Erros que o cancelamento mandou para o relatório de erros (ADR-0017). */
let captured: { error: unknown; context?: Record<string, unknown> }[] = []
const recordSettlement: CancellationSettlement = { settle: async (input) => void settled.push(input) }

async function makeApp(now: string, settlement: CancellationSettlement = recordSettlement) {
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
        settlement,
        errors: { capture: (error, context) => void captured.push({ error, context }), async flush() {} },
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

/**
 * Navalha: Léo (gerente que atende) faz Corte de 30 min por R$ 50; Ana é a segunda gerente.
 * Zé é cliente; Bia é cliente de outro agendamento.
 */
async function scenario() {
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
  await call(app, leo, 'POST', `/memberships/${membershipId}/availability`, {
    weekday: 1,
    startMinute: 9 * 60,
    endMinute: 12 * 60,
    validFrom: '2026-11-01',
  })

  const ana = await signUp(app, 'Ana', 'ana@exemplo.com')
  const invitation = sentInvitationResponseSchema.parse(
    (await call(app, leo, 'POST', `/barbershops/${shopId}/invitations`, { email: 'ana@exemplo.com', kind: 'manager' })).json(),
  ).invitation
  await call(app, ana, 'POST', `/invitations/${invitation.id}/accept`)

  const ze = await signUp(app, 'Zé', 'ze@exemplo.com')
  const bia = await signUp(app, 'Bia', 'bia@exemplo.com')

  /** Agenda pelo Zé num horário de segunda, com o relógio em `bookedAt`. */
  const book = async (time: string, bookedAt: string) =>
    appointmentResponseSchema.parse(
      (await call(await makeApp(bookedAt), ze, 'POST', `/barbershops/${shopId}/appointments`, {
        serviceId,
        membershipId,
        startsAt: at(time),
        paymentMethod: 'on_site',
      })).json(),
    ).appointment.id

  return { leo, ana, ze, bia, shopId, book }
}

const cancelAt = async (now: string, token: string, appointmentId: string) =>
  call(await makeApp(now), token, 'POST', `/appointments/${appointmentId}/cancel`)

const previewAt = async (now: string, token: string, appointmentId: string) =>
  call(await makeApp(now), token, 'GET', `/appointments/${appointmentId}/cancellation`)

const notices = async (token: string) =>
  noticeListResponseSchema.parse((await call(await makeApp(at('12:00')), token, 'GET', '/me/notices')).json())

beforeEach(async () => {
  settled = []
  captured = []
  await db.$executeRaw`TRUNCATE TABLE schedule_closures, notices, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('cancelamento (spec 004, R1–R5)', () => {
  it('CA1: agendado com 3 dias; cancelando 14h antes o cliente recupera 75%; a prévia mostra o mesmo', async () => {
    const { ze, book } = await scenario()
    const id = await book('10:00', at('10:00', '2026-12-04'))

    const preview = cancellationPreviewResponseSchema.parse((await previewAt(at('20:00', '2026-12-06'), ze, id)).json())
    expect(preview.cancellation).toEqual({
      refundablePercentage: 75,
      refundableCents: 3750,
      retainedCents: 1250,
      cancelledBy: 'client',
      paymentMethod: 'on_site',
    })

    const response = await cancelAt(at('20:00', '2026-12-06'), ze, id)
    expect(response.statusCode).toBe(200)
    expect(cancelAppointmentResponseSchema.parse(response.json()).cancellation.refundablePercentage).toBe(75)
    expect(await db.appointment.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'cancelled',
      cancelledBy: 'client',
      refundablePercentage: 75,
      cancelledAt: new Date(at('20:00', '2026-12-06')),
    })
    expect(settled).toEqual([expect.objectContaining({ appointmentId: id, refundableCents: 3750, retainedCents: 1250 })])
  })

  it('CA1: cancelando 30 min antes, o cliente não recupera nada', async () => {
    const { ze, book } = await scenario()
    const id = await book('10:00', at('10:00', '2026-12-04'))

    const response = await cancelAt(at('09:30'), ze, id)

    expect(cancelAppointmentResponseSchema.parse(response.json()).cancellation).toMatchObject({
      refundablePercentage: 0,
      retainedCents: 5000,
    })
  })

  it('CA2: agendado no mesmo dia; mais de 1h antes recupera tudo, 1h ou menos nada', async () => {
    const { ze, book } = await scenario()
    const early = await book('11:00', at('08:00'))
    const late = await book('11:30', at('08:00'))

    expect(cancellationPreviewResponseSchema.parse((await previewAt(at('09:00'), ze, early)).json()).cancellation.refundablePercentage).toBe(100)
    expect(cancellationPreviewResponseSchema.parse((await previewAt(at('10:45'), ze, late)).json()).cancellation.refundablePercentage).toBe(0)
  })

  it('CA3: barbeiro e gerente cancelam com 100% para o cliente, a qualquer momento', async () => {
    const { leo, ana, book } = await scenario()
    const byBarber = await book('10:00', at('10:00', '2026-12-04'))
    const byManager = await book('11:00', at('10:00', '2026-12-04'))

    const barber = cancelAppointmentResponseSchema.parse((await cancelAt(at('09:55'), leo, byBarber)).json())
    const manager = cancelAppointmentResponseSchema.parse((await cancelAt(at('10:55'), ana, byManager)).json())

    expect(barber.cancellation).toMatchObject({ cancelledBy: 'barber', refundablePercentage: 100 })
    expect(manager.cancellation).toMatchObject({ cancelledBy: 'manager', refundablePercentage: 100 })
  })

  it('CA4: cada gerente recebe um aviso não lido (menos quem cancelou); ler zera o contador', async () => {
    const { ze, leo, ana, book } = await scenario()
    const byClient = await book('10:00', at('10:00', '2026-12-04'))
    const byAna = await book('11:00', at('10:00', '2026-12-04'))

    await cancelAt(at('20:00', '2026-12-06'), ze, byClient)
    await cancelAt(at('20:00', '2026-12-06'), ana, byAna)

    const forLeo = await notices(leo)
    expect(forLeo.unreadCount).toBe(2)
    expect(forLeo.notices[1]?.message).toMatch(/^Cancelado pelo cliente: Corte de Zé com Léo na Navalha, seg\.?,? 07\/12/)
    expect(forLeo.notices[0]?.message).toMatch(/^Cancelado pela gerência/)
    const forAna = await notices(ana)
    expect(forAna.notices.map((notice) => notice.appointmentId)).toEqual([byClient])

    expect((await call(await makeApp(at('12:00')), leo, 'POST', '/me/notices/read')).statusCode).toBe(204)
    expect((await notices(leo)).unreadCount).toBe(0)
    // O cliente é avisado quando quem cancela é a barbearia (a Ana cancelou um), não quando é ele.
    const forZe = await notices(ze)
    expect(forZe.notices.map((notice) => notice.appointmentId)).toEqual([byAna])
    expect(forZe.notices[0]?.message).toMatch(/^Cancelado pela gerência: Corte com Léo na Navalha/)
  })

  it('depois do horário não se cancela: 409, e o agendamento continua como estava', async () => {
    const { leo, book } = await scenario()
    const id = await book('10:00', at('10:00', '2026-12-04'))

    const response = await cancelAt(at('10:00'), leo, id)

    expect(response.statusCode).toBe(409)
    expect(response.json()).toMatchObject({ error: 'ALREADY_STARTED' })
    expect((await previewAt(at('11:00'), leo, id)).statusCode).toBe(409)
    expect((await db.appointment.findUniqueOrThrow({ where: { id } })).status).toBe('confirmed')
    expect(settled).toEqual([])
  })

  it('outro cliente recebe 404; cancelar de novo dá 409; nada muda', async () => {
    const { ze, bia, book } = await scenario()
    const id = await book('10:00', at('10:00', '2026-12-04'))

    expect((await cancelAt(at('20:00', '2026-12-06'), bia, id)).statusCode).toBe(404)
    expect((await previewAt(at('20:00', '2026-12-06'), bia, id)).statusCode).toBe(404)
    expect((await db.appointment.findUniqueOrThrow({ where: { id } })).status).toBe('confirmed')

    await cancelAt(at('20:00', '2026-12-06'), ze, id)
    const again = await cancelAt(at('20:01', '2026-12-06'), ze, id)
    expect(again.statusCode).toBe(409)
    expect(again.json()).toMatchObject({ error: 'INVALID_STATUS' })
    expect(settled).toHaveLength(1)
  })

  it('se o acerto do pagamento falha, o cancelamento vale, os gerentes são avisados e o erro vai para o relatório', async () => {
    const { ze, leo, book } = await scenario()
    const id = await book('10:00', at('10:00', '2026-12-04'))
    const failing: CancellationSettlement = {
      settle: async () => {
        throw new Error('provedor recusou o reembolso')
      },
    }

    const response = await call(await makeApp(at('20:00', '2026-12-06'), failing), ze, 'POST', `/appointments/${id}/cancel`)

    expect(response.statusCode).toBe(200)
    expect((await db.appointment.findUniqueOrThrow({ where: { id } })).status).toBe('cancelled')
    expect((await notices(leo)).unreadCount).toBe(1)
    expect(captured).toHaveLength(1)
    expect(captured[0]?.context).toMatchObject({ step: 'cancellation_settlement', appointmentId: id })
  })

  it('o horário cancelado volta a ficar livre', async () => {
    const { ze, shopId, book } = await scenario()
    const id = await book('10:00', at('10:00', '2026-12-04'))
    await cancelAt(at('20:00', '2026-12-06'), ze, id)

    const service = await db.service.findFirstOrThrow({ where: { barbershopId: shopId } })
    const slots = (
      await call(await makeApp(at('20:00', '2026-12-06')), ze, 'GET', `/barbershops/${shopId}/services/${service.id}/slots?date=2026-12-07`)
    ).json() as { slots: { startsAt: string }[] }
    expect(slots.slots.map((slot) => slot.startsAt)).toContain('2026-12-07T13:00:00.000Z')
  })
})
