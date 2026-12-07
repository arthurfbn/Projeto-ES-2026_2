import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  appointmentResponseSchema,
  barbershopResponseSchema,
  createClosureResponseSchema,
  sentInvitationResponseSchema,
  serviceResponseSchema,
} from '@shavey/contracts'
import { buildApp } from './app'
import {
  createAgendaModule,
  createAppointmentPaymentState,
  createAppointmentSummaries,
  createAttendanceCounts,
  createReviewRatings,
} from './modules/agenda'
import { createNoticePublisher, createNoticesModule } from './modules/avisos'
import {
  createBarbershopProfilesQuery,
  createBarbershopsModule,
  createBookingCatalog,
  createCommissionCatalog,
} from './modules/barbearias'
import { createCommissionLedger, createCommissionsModule } from './modules/comissoes'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from './modules/identidade'
import { createPaymentsModule, createPaymentTips } from './modules/pagamentos'
import { fixedClock } from './shared/clock'
import { createDb } from './shared/db/prisma'

/**
 * Matriz de autorização (spec 004, R23; skill seguranca-authz): toda rota de negócio, chamada por
 * um visitante, responde 401; chamada por um usuário que entrou mas não tem relação nenhuma com os
 * dados, responde 403 ou 404 (sem revelar nem alterar nada). Rota nova sem checagem quebra este teste.
 * A tabela de quem pode chamar cada rota está em docs/seguranca/autorizacao-rotas.md.
 */

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)
const clock = fixedClock('2026-12-06T20:00:00-03:00')
const at = (time: string) => `2026-12-07T${time}:00-03:00`

async function makeApp() {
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
      createPaymentsModule({
        db,
        clock,
        parsers: { stripe: null },
        appointments: createAppointmentPaymentState(db, clock),
        summaries: createAppointmentSummaries({ db, catalog: createBookingCatalog(db) }),
        requireUser: identity.requireUser,
        catalog: createBookingCatalog(db),
        users,
        gateway: null,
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
      createNoticesModule({ db, requireUser: identity.requireUser }),
    ],
  })
}

type App = Awaited<ReturnType<typeof makeApp>>
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
type Route = { method: Method; url: string; body?: unknown }

let app: App
let routes: Route[] = []
/**
 * Listas da barbearia filtradas pelo papel (gerente: todas; barbeiro: as dos agendamentos dele):
 * quem não é da barbearia recebe a lista vazia, em vez de 403/404. Não revela nada, mas foge de R23
 * (decisão da dupla em aberto, PR #79).
 */
let filteredLists: { route: Route; key: string }[] = []
let outsider = ''

function call(token: string | null, { method, url, body }: Route) {
  return app.inject({
    method,
    url,
    ...(body === undefined ? {} : { payload: body as object }),
    ...(token ? { cookies: { [SESSION_COOKIE]: token } } : {}),
  })
}

async function signUp(name: string, email: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/auth/signup',
    payload: { name, email, phone: '11987654321', password: 'segredo123' },
  })
  return response.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? ''
}

beforeAll(async () => {
  await db.$executeRaw`TRUNCATE TABLE charge_disputes, client_blocks, outstanding_charges, reviews, commission_entries, commission_activations, commission_rules, schedule_closures, notices, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
  app = await makeApp()

  // Navalha do Léo (gerente que atende), com serviço, disponibilidade, um agendamento do Zé,
  // um convite pendente para a Bia e um fechamento de agenda do Léo.
  const leo = await signUp('Léo', 'leo@exemplo.com')
  const shop = barbershopResponseSchema.parse(
    (await call(leo, {
      method: 'POST',
      url: '/barbershops',
      body: { name: 'Navalha', cep: '01310100', street: 'Avenida Paulista', number: '1578', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP', alsoBarber: true },
    })).json(),
  ).barbershop.id
  const service = serviceResponseSchema.parse(
    (await call(leo, { method: 'POST', url: `/barbershops/${shop}/services`, body: { name: 'Corte', priceCents: 5000, durationMinutes: 30 } })).json(),
  ).service.id
  const membership = (await db.barberMembership.findFirstOrThrow({ where: { barbershopId: shop } })).id
  await call(leo, { method: 'PUT', url: `/barbershops/${shop}/memberships/${membership}/services/${service}`, body: {} })
  await call(leo, { method: 'POST', url: `/memberships/${membership}/availability`, body: { weekday: 1, startMinute: 540, endMinute: 720, validFrom: '2026-11-01' } })
  const availability = (await db.barberAvailability.findFirstOrThrow({ where: { membershipId: membership } })).id

  await signUp('Bia', 'bia@exemplo.com')
  const invitation = sentInvitationResponseSchema.parse(
    (await call(leo, { method: 'POST', url: `/barbershops/${shop}/invitations`, body: { email: 'bia@exemplo.com', kind: 'barber' } })).json(),
  ).invitation.id

  const ze = await signUp('Zé', 'ze@exemplo.com')
  const appointment = appointmentResponseSchema.parse(
    (await call(ze, { method: 'POST', url: `/barbershops/${shop}/appointments`, body: { serviceId: service, membershipId: membership, startsAt: at('10:00'), paymentMethod: 'on_site' } })).json(),
  ).appointment.id
  const closure = createClosureResponseSchema.parse(
    (await call(leo, { method: 'POST', url: '/me/schedule-closures', body: { startsAt: at('11:30'), endsAt: at('12:00') } })).json(),
  ).closure.id

  // Semana 3 do Arthur: regra de comissão ativada para o Léo, e uma cobrança em aberto do Zé
  // (de outro agendamento) com bloqueio e contestação.
  await call(leo, { method: 'POST', url: `/barbershops/${shop}/commission-rules`, body: { name: 'Padrão 40%', kind: 'percentage', percentageBp: 4000 } })
  const rule = (await db.commissionRule.findFirstOrThrow({ where: { barbershopId: shop } })).id
  const activation = (
    await db.commissionActivation.create({ data: { barbershopId: shop, ruleId: rule, membershipId: membership, startsOn: new Date('2026-12-01') } })
  ).id
  const owed = appointmentResponseSchema.parse(
    (await call(ze, { method: 'POST', url: `/barbershops/${shop}/appointments`, body: { serviceId: service, membershipId: membership, startsAt: at('09:00'), paymentMethod: 'on_site' } })).json(),
  ).appointment.id
  const zeId = (await db.user.findUniqueOrThrow({ where: { email: 'ze@exemplo.com' } })).id
  const leoId = (await db.user.findUniqueOrThrow({ where: { email: 'leo@exemplo.com' } })).id
  const charge = (
    await db.outstandingCharge.create({ data: { barbershopId: shop, appointmentId: owed, clientUserId: zeId, amountCents: 5000, reason: 'late_cancellation' } })
  ).id
  const block = (
    await db.clientBlock.create({ data: { barbershopId: shop, scope: 'barbershop', clientUserId: zeId, chargeId: charge, createdByUserId: leoId } })
  ).id
  const dispute = (await db.chargeDispute.create({ data: { barbershopId: shop, chargeId: charge, clientUserId: zeId } })).id

  outsider = await signUp('Intrusa', 'intrusa@exemplo.com')

  const later = { startsAt: at('11:00') }
  // Página da barbearia e horários livres: qualquer conta vê, então só entram na checagem do 401.
  sessionOnly.push(
    { method: 'GET', url: `/barbershops/${shop}/page` },
    { method: 'GET', url: `/barbershops/${shop}/services/${service}/slots?date=2026-12-07` },
  )
  filteredLists = [
    { route: { method: 'GET', url: `/barbershops/${shop}/outstanding-charges` }, key: 'charges' },
    { route: { method: 'GET', url: `/barbershops/${shop}/blocks` }, key: 'blocks' },
  ]
  routes = [
    // Gestão da barbearia (só gerente)
    { method: 'GET', url: `/barbershops/${shop}` },
    { method: 'GET', url: `/barbershops/${shop}/services` },
    { method: 'POST', url: `/barbershops/${shop}/services`, body: { name: 'Barba', priceCents: 3000, durationMinutes: 30 } },
    { method: 'PATCH', url: `/barbershops/${shop}/services/${service}`, body: { priceCents: 1 } },
    { method: 'GET', url: `/barbershops/${shop}/memberships` },
    { method: 'PATCH', url: `/barbershops/${shop}/memberships/${membership}`, body: { isActive: false } },
    { method: 'PUT', url: `/barbershops/${shop}/memberships/${membership}/shift`, body: { windows: [] } },
    { method: 'GET', url: `/barbershops/${shop}/memberships/${membership}/services` },
    { method: 'PUT', url: `/barbershops/${shop}/memberships/${membership}/services/${service}`, body: { priceCents: 1 } },
    { method: 'DELETE', url: `/barbershops/${shop}/memberships/${membership}/services/${service}` },
    { method: 'GET', url: `/barbershops/${shop}/invitations` },
    { method: 'POST', url: `/barbershops/${shop}/invitations`, body: { email: 'intrusa@exemplo.com', kind: 'manager' } },
    { method: 'POST', url: `/barbershops/${shop}/invitations/${invitation}/cancel` },
    { method: 'GET', url: `/barbershops/${shop}/appointments?date=2026-12-07` },
    // Vínculo e disponibilidade (só o próprio barbeiro)
    { method: 'GET', url: `/memberships/${membership}` },
    { method: 'GET', url: `/memberships/${membership}/availability` },
    { method: 'POST', url: `/memberships/${membership}/availability`, body: { weekday: 2, startMinute: 540, endMinute: 600, validFrom: '2026-11-01' } },
    { method: 'DELETE', url: `/memberships/${membership}/availability/${availability}` },
    // Convite (só o convidado)
    { method: 'POST', url: `/invitations/${invitation}/accept` },
    { method: 'POST', url: `/invitations/${invitation}/decline` },
    // Agendamento (cliente, barbeiro do agendamento ou gerente, conforme a ação)
    { method: 'GET', url: `/appointments/${appointment}/cancellation` },
    { method: 'POST', url: `/appointments/${appointment}/cancel` },
    { method: 'POST', url: `/appointments/${appointment}/start` },
    { method: 'POST', url: `/appointments/${appointment}/no-show` },
    { method: 'POST', url: `/appointments/${appointment}/complete`, body: { method: 'pix' } },
    { method: 'POST', url: `/appointments/${appointment}/reschedule`, body: later },
    { method: 'POST', url: `/appointments/${appointment}/reschedule-proposal`, body: later },
    { method: 'POST', url: `/appointments/${appointment}/reschedule-proposal/accept` },
    { method: 'POST', url: `/appointments/${appointment}/reschedule-proposal/decline` },
    { method: 'POST', url: `/appointments/${appointment}/review`, body: { rating: 5 } },
    // Comissões (gerente gerencia; o barbeiro vê as próprias)
    { method: 'GET', url: `/barbershops/${shop}/commission-rules` },
    { method: 'POST', url: `/barbershops/${shop}/commission-rules`, body: { name: 'Intrusa', kind: 'percentage', percentageBp: 9000 } },
    { method: 'POST', url: `/barbershops/${shop}/commission-rules/${rule}/activations`, body: { membershipIds: [membership], startsOn: '2026-12-08' } },
    { method: 'POST', url: `/barbershops/${shop}/commission-activations/${activation}/end`, body: { endsOn: '2026-12-07' } },
    // Proposta de comissão (só o barbeiro do vínculo responde, R18c)
    { method: 'POST', url: `/me/commission-proposals/${activation}/accept` },
    { method: 'POST', url: `/me/commission-proposals/${activation}/decline` },
    { method: 'GET', url: `/barbershops/${shop}/memberships/${membership}/commission-activations` },
    { method: 'GET', url: `/barbershops/${shop}/memberships/${membership}/commission-entries` },
    { method: 'GET', url: `/memberships/${membership}/commission-activations` },
    { method: 'GET', url: `/memberships/${membership}/commission-entries` },
    // Cobrança em aberto, bloqueio e contestação (cliente da cobrança; barbeiro ou gerente da barbearia)
    { method: 'POST', url: `/barbershops/${shop}/outstanding-charges/${charge}/settle`, body: { method: 'pix' } },
    { method: 'POST', url: `/outstanding-charges/${charge}/checkout` },
    { method: 'POST', url: `/outstanding-charges/${charge}/disputes`, body: { note: null } },
    { method: 'POST', url: `/barbershops/${shop}/blocks`, body: { chargeId: charge, scope: 'barbershop' } },
    { method: 'DELETE', url: `/barbershops/${shop}/blocks/${block}` },
    { method: 'GET', url: `/barbershops/${shop}/disputes` },
    { method: 'POST', url: `/barbershops/${shop}/disputes/${dispute}/accept`, body: { method: 'cash' } },
    { method: 'POST', url: `/barbershops/${shop}/disputes/${dispute}/reject` },
    // Fechamento de agenda (só o próprio barbeiro)
    { method: 'DELETE', url: `/me/schedule-closures/${closure}` },
    { method: 'POST', url: '/me/schedule-closures', body: { barbershopId: shop, startsAt: at('09:00'), endsAt: at('10:00') } },
  ]
})

afterAll(async () => {
  await db.$disconnect()
})

/** Rotas que só pedem sessão: o visitante recebe 401 (a resposta é sempre sobre o próprio usuário). */
const sessionOnly: Route[] = [
  { method: 'GET', url: '/me' },
  { method: 'GET', url: '/me/appointments' },
  { method: 'GET', url: '/me/notices' },
  { method: 'POST', url: '/me/notices/read' },
  { method: 'GET', url: '/me/recent-barbershops' },
  { method: 'GET', url: '/me/schedule-closures' },
  { method: 'GET', url: '/me/dashboard' },
  { method: 'GET', url: '/me/manager-dashboard' },
  { method: 'GET', url: '/me/commission-proposals' },
  { method: 'GET', url: '/me/outstanding-charges' },
  { method: 'GET', url: '/invitations' },
  { method: 'GET', url: '/barbershops/search?q=navalha' },
  { method: 'GET', url: '/platform-services' },
]

describe('matriz de autorização (spec 004, R23)', () => {
  it('visitante recebe 401 em toda rota de negócio', async () => {
    for (const route of [...routes, ...filteredLists.map((list) => list.route), ...sessionOnly]) {
      const response = await call(null, route)
      expect({ route: `${route.method} ${route.url}`, status: response.statusCode }).toEqual({
        route: `${route.method} ${route.url}`,
        status: 401,
      })
    }
  })

  it('usuário sem relação com os dados recebe 403 ou 404, sem revelar nem alterar nada', async () => {
    const before = await snapshot()
    const allowed: string[] = []
    for (const route of routes) {
      const response = await call(outsider, route)
      if (![403, 404].includes(response.statusCode)) allowed.push(`${route.method} ${route.url} → ${response.statusCode} ${response.body}`)
    }
    expect(allowed).toEqual([])
    expect(await snapshot()).toEqual(before)
  })

  it('nas listas filtradas pelo papel, quem não é da barbearia recebe a lista vazia', async () => {
    for (const { route, key } of filteredLists) {
      const response = await call(outsider, route)
      expect({ route: `${route.method} ${route.url}`, status: response.statusCode, items: response.json()[key] }).toEqual({
        route: `${route.method} ${route.url}`,
        status: 200,
        items: [],
      })
    }
  })
})

/** O que as rotas acima poderiam mudar: nada disso pode mexer depois das chamadas da intrusa. */
async function snapshot() {
  const [services, memberships, invitations, appointments, availabilities, closures, barberServices, money] = await Promise.all([
    db.service.findMany({ select: { id: true, priceCents: true, isActive: true }, orderBy: { id: 'asc' } }),
    db.barberMembership.findMany({ select: { id: true, isActive: true }, orderBy: { id: 'asc' } }),
    db.invitation.findMany({ select: { id: true, status: true }, orderBy: { id: 'asc' } }),
    db.appointment.findMany({ select: { id: true, status: true, startsAt: true, proposedStartsAt: true }, orderBy: { id: 'asc' } }),
    db.barberAvailability.count(),
    db.scheduleClosure.count(),
    db.barberService.findMany({ select: { id: true, priceCents: true }, orderBy: { id: 'asc' } }),
    Promise.all([
      db.commissionRule.count(),
      db.commissionActivation.findMany({ select: { id: true, endsOn: true }, orderBy: { id: 'asc' } }),
      db.outstandingCharge.findMany({ select: { id: true, status: true }, orderBy: { id: 'asc' } }),
      db.clientBlock.count(),
      db.chargeDispute.findMany({ select: { id: true, status: true }, orderBy: { id: 'asc' } }),
      db.payment.count(),
      db.review.count(),
    ]),
  ])
  return { services, memberships, invitations, appointments, availabilities, closures, barberServices, money }
}
