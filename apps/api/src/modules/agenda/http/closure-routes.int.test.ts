import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appointmentResponseSchema,
  barbershopResponseSchema,
  closureListResponseSchema,
  createClosureResponseSchema,
  noticeListResponseSchema,
  sentInvitationResponseSchema,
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

/** Segunda 07/12. Agendamentos e fechamentos feitos no domingo à noite. */
const at = (time: string, date = '2026-12-07') => `${date}T${time}:00-03:00`
const sundayNight = at('21:00', '2026-12-06')

async function makeApp(now = sundayNight) {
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

function call(app: App, token: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) {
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

async function corteIn(app: App, managerToken: string, shopId: string) {
  return serviceResponseSchema.parse(
    (await call(app, managerToken, 'POST', `/barbershops/${shopId}/services`, { name: 'Corte', priceCents: 5000, durationMinutes: 30 })).json(),
  ).service.id
}

/**
 * Léo atende na Navalha (dele) seg 09:00–12:00 e na Capital (da Ana) seg 14:00–18:00.
 * Zé agenda com ele às 10:00 na Navalha e às 15:00 e 16:00 na Capital.
 */
async function scenario(app: App) {
  const leo = await signUp(app, 'Léo', 'leo@exemplo.com')
  const navalha = barbershopResponseSchema.parse((await call(app, leo, 'POST', '/barbershops', newShop('Navalha', true))).json()).barbershop.id
  const ana = await signUp(app, 'Ana', 'ana@exemplo.com')
  const capital = barbershopResponseSchema.parse((await call(app, ana, 'POST', '/barbershops', newShop('Capital', false))).json()).barbershop.id
  const invitation = sentInvitationResponseSchema.parse(
    (await call(app, ana, 'POST', `/barbershops/${capital}/invitations`, { email: 'leo@exemplo.com', kind: 'barber' })).json(),
  ).invitation
  await call(app, leo, 'POST', `/invitations/${invitation.id}/accept`)

  const shops = { navalha: { id: navalha, manager: leo }, capital: { id: capital, manager: ana } }
  const ids: Record<string, { serviceId: string; membershipId: string }> = {}
  for (const [key, shop] of Object.entries(shops)) {
    const serviceId = await corteIn(app, shop.manager, shop.id)
    const membershipId = (await db.barberMembership.findFirstOrThrow({ where: { barbershopId: shop.id } })).id
    await call(app, shop.manager, 'PUT', `/barbershops/${shop.id}/memberships/${membershipId}/services/${serviceId}`, {})
    const [start, end] = key === 'navalha' ? [9, 12] : [14, 18]
    await call(app, leo, 'POST', `/memberships/${membershipId}/availability`, {
      weekday: 1,
      startMinute: (start ?? 0) * 60,
      endMinute: (end ?? 0) * 60,
      validFrom: '2026-11-01',
    })
    ids[key] = { serviceId, membershipId }
  }

  const ze = await signUp(app, 'Zé', 'ze@exemplo.com')
  const book = async (shop: 'navalha' | 'capital', time: string) =>
    appointmentResponseSchema.parse(
      (await call(app, ze, 'POST', `/barbershops/${shops[shop].id}/appointments`, {
        serviceId: ids[shop]?.serviceId,
        membershipId: ids[shop]?.membershipId,
        startsAt: at(time),
        paymentMethod: 'on_site',
      })).json(),
    ).appointment.id
  const appointments = { navalha10: await book('navalha', '10:00'), capital15: await book('capital', '15:00'), capital16: await book('capital', '16:00') }
  return { leo, ana, ze, navalha, capital, ids, appointments }
}

const statusOf = async (id: string) => (await db.appointment.findUniqueOrThrow({ where: { id } })).status
const close = (app: App, token: string, body: unknown) => call(app, token, 'POST', '/me/schedule-closures', body)

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE schedule_closures, notices, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('fechamento de agenda (spec 004, R13)', () => {
  it('CA9: fechar a Capital das 13:00 às 18:00 cancela os dois de lá com 100% e o período some dos horários livres', async () => {
    const app = await makeApp()
    const { leo, ana, capital, ids, appointments } = await scenario(app)

    const response = await close(app, leo, { barbershopId: capital, startsAt: at('13:00'), endsAt: at('18:00') })

    expect(response.statusCode).toBe(201)
    expect(createClosureResponseSchema.parse(response.json())).toMatchObject({
      cancelledCount: 2,
      closure: { barbershop: { id: capital, name: 'Capital' } },
    })
    for (const id of [appointments.capital15, appointments.capital16]) {
      expect(await db.appointment.findUniqueOrThrow({ where: { id } })).toMatchObject({
        status: 'cancelled',
        cancelledBy: 'barber',
        refundablePercentage: 100,
      })
    }
    expect(await statusOf(appointments.navalha10)).toBe('confirmed')

    const slots = slotsResponseSchema.parse(
      (await call(app, ana, 'GET', `/barbershops/${capital}/services/${ids.capital?.serviceId}/slots?date=2026-12-07`)).json(),
    )
    expect(slots.slots).toEqual([])
    const notices = noticeListResponseSchema.parse((await call(app, ana, 'GET', '/me/notices')).json())
    expect(notices.unreadCount).toBe(2)
  })

  it('fechar o resto de hoje deixa como está o agendamento que já começou (#102): só o seguinte é cancelado', async () => {
    const { leo, capital, ze, appointments } = await scenario(await makeApp())

    const response = await close(await makeApp(at('15:20')), leo, { barbershopId: capital, startsAt: at('15:20'), endsAt: at('18:00') })

    expect(response.statusCode).toBe(201)
    expect(createClosureResponseSchema.parse(response.json())).toMatchObject({ cancelledCount: 1 })
    expect(await statusOf(appointments.capital15)).toBe('confirmed')
    expect(await statusOf(appointments.capital16)).toBe('cancelled')
    // O cliente é avisado do cancelamento pela barbearia (#102).
    const notices = noticeListResponseSchema.parse((await call(await makeApp(at('15:20')), ze, 'GET', '/me/notices')).json())
    expect(notices.notices.map((notice) => notice.appointmentId)).toEqual([appointments.capital16])
  })

  it('fechar "em todas" cancela nas duas barbearias e avisa os gerentes de cada uma (menos quem fechou)', async () => {
    const app = await makeApp()
    const { leo, ana, appointments } = await scenario(app)

    const response = await close(app, leo, { startsAt: at('00:00'), endsAt: at('00:00', '2026-12-08') })

    expect(createClosureResponseSchema.parse(response.json())).toMatchObject({ cancelledCount: 3, closure: { barbershop: null } })
    for (const id of Object.values(appointments)) expect(await statusOf(id)).toBe('cancelled')
    expect(noticeListResponseSchema.parse((await call(app, ana, 'GET', '/me/notices')).json()).unreadCount).toBe(2)
    expect(noticeListResponseSchema.parse((await call(app, leo, 'GET', '/me/notices')).json()).unreadCount).toBe(0)
  })

  it('fechar uma hora na Navalha tira só aqueles horários de lá; a Capital segue livre', async () => {
    const app = await makeApp()
    const { leo, ze, navalha, capital, ids } = await scenario(app)
    await close(app, leo, { barbershopId: navalha, startsAt: at('11:00'), endsAt: at('12:00') })

    const starts = async (shopId: string, serviceId?: string) =>
      slotsResponseSchema
        .parse((await call(app, ze, 'GET', `/barbershops/${shopId}/services/${serviceId}/slots?date=2026-12-07`)).json())
        .slots.map((slot) => slot.startsAt)

    const navalhaSlots = await starts(navalha, ids.navalha?.serviceId)
    expect(navalhaSlots).toContain('2026-12-07T13:30:00.000Z') // 10:30
    expect(navalhaSlots).not.toContain('2026-12-07T13:45:00.000Z') // 10:45 terminaria 11:15
    expect(navalhaSlots).not.toContain('2026-12-07T14:00:00.000Z') // 11:00
    expect((await starts(capital, ids.capital?.serviceId)).length).toBeGreaterThan(0)
  })

  it('período inválido ou que já passou dá 400; barbearia onde não atende dá 404; nada é criado', async () => {
    const app = await makeApp()
    const { leo, ze, capital } = await scenario(app)
    const outsider = await signUp(app, 'Bia', 'bia@exemplo.com')

    expect((await close(app, leo, { startsAt: at('18:00'), endsAt: at('13:00') })).statusCode).toBe(400)
    const past = await close(app, leo, { startsAt: at('08:00', '2026-12-06'), endsAt: at('09:00', '2026-12-06') })
    expect(past.statusCode).toBe(400)
    expect(past.json()).toMatchObject({ error: 'PERIOD_IN_PAST' })
    expect((await close(app, ze, { startsAt: at('13:00'), endsAt: at('18:00') })).statusCode).toBe(404)
    expect((await close(app, outsider, { barbershopId: capital, startsAt: at('13:00'), endsAt: at('18:00') })).statusCode).toBe(404)
    expect(await db.scheduleClosure.count()).toBe(0)
  })

  it('o barbeiro lista e remove os próprios fechamentos; o de outro não é encontrado', async () => {
    const app = await makeApp()
    const { leo, ze, capital } = await scenario(app)
    await close(app, leo, { barbershopId: capital, startsAt: at('13:00'), endsAt: at('18:00') })
    await close(app, leo, { startsAt: at('09:00', '2026-12-14'), endsAt: at('12:00', '2026-12-14') })

    const list = closureListResponseSchema.parse((await call(app, leo, 'GET', '/me/schedule-closures')).json())
    expect(list.closures.map((closure) => closure.barbershop?.name ?? 'todas')).toEqual(['Capital', 'todas'])

    const first = list.closures[0]?.id
    expect((await call(app, ze, 'DELETE', `/me/schedule-closures/${first}`)).statusCode).toBe(404)
    expect((await call(app, leo, 'DELETE', `/me/schedule-closures/${first}`)).statusCode).toBe(204)
    expect(closureListResponseSchema.parse((await call(app, leo, 'GET', '/me/schedule-closures')).json()).closures).toHaveLength(1)
  })
})
