import { createHmac } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appointmentResponseSchema,
  barbershopResponseSchema,
  serviceResponseSchema,
  slotsResponseSchema,
} from '@shavey/contracts'
import { buildApp } from '../../../app'
import { fixedClock } from '../../../shared/clock'
import { createDb } from '../../../shared/db/prisma'
import { createCommissionLedger } from '../../comissoes'
import { createAgendaModule, createAppointmentPaymentState, createAppointmentSummaries } from '../../agenda'
import { createNoticePublisher } from '../../avisos'
import { createBarbershopProfilesQuery, createBarbershopsModule, createBookingCatalog } from '../../barbearias'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from '../../identidade'
import { createOnlineCheckout, createPaymentsModule, createStripeEventParser, type PaymentGateway } from '../index'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)
// Domingo 29/11 à noite; 30/11 é segunda.
const clock = fixedClock('2026-11-29T20:00:00-03:00')
const at = (time: string) => `2026-11-30T${time}:00-03:00`
const web = 'http://localhost:5173'
const webhookSecret = 'whsec_test_shavey'

type CheckoutCall = Parameters<PaymentGateway['createCheckout']>[0]

/** Fronteira externa: o Stripe é falso no Checkout; o webhook usa o parser real com assinatura. */
function fakeGateway(options: { fail?: boolean } = {}) {
  const calls: CheckoutCall[] = []
  const gateway: PaymentGateway = {
    provider: 'stripe',
    async createCheckout(request) {
      calls.push(request)
      if (options.fail) throw new Error('Stripe fora do ar')
      return { providerSessionId: `cs_test_${calls.length}`, checkoutUrl: `https://checkout.stripe.test/pay/${request.paymentId}` }
    },
    async refund() {},
    async expireCheckout() {},
  }
  return { gateway, calls }
}

async function makeApp(options: { gateway?: PaymentGateway | null; parser?: boolean } = {}) {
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
    allowedOrigins: [web],
    modules: [
      identity,
      createBarbershopsModule({ db, clock, requireUser: identity.requireUser, users }),
      createAgendaModule({
        db,
        clock,
        requireUser: identity.requireUser,
        catalog: createBookingCatalog(db),
        users,
        checkout: createOnlineCheckout({ db, clock, gateway: options.gateway ?? null }),
        notices: createNoticePublisher(db),
        commissions: createCommissionLedger(db),
      }),
      createPaymentsModule({
        db,
        clock,
        parsers: { stripe: options.parser === false ? null : createStripeEventParser(webhookSecret) },
        appointments: createAppointmentPaymentState(db, clock),
        summaries: createAppointmentSummaries({ db, catalog: createBookingCatalog(db) }),
        requireUser: identity.requireUser,
        catalog: createBookingCatalog(db),
        users,
        gateway: options.gateway ?? null,
      }),
    ],
  })
}

type App = Awaited<ReturnType<typeof makeApp>>

function call(app: App, token: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  return app.inject({ method, url, payload: payload as object, cookies: { [SESSION_COOKIE]: token }, headers: { origin: web } })
}

async function signUp(app: App, name: string, email: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/auth/signup',
    payload: { name, email, phone: '11987654321', password: 'segredo123' },
  })
  return response.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? ''
}

/** Navalha: Léo faz Corte de 30 min por R$ 50, seg 09:00–12:00. */
async function navalha(app: App) {
  const leoToken = await signUp(app, 'Léo', 'leo@exemplo.com')
  const shop = await call(app, leoToken, 'POST', '/barbershops', {
    name: 'Navalha',
    cep: '01310100',
    addressLine: 'Avenida Paulista',
    number: '1578',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    alsoBarber: true,
  })
  const shopId = barbershopResponseSchema.parse(shop.json()).barbershop.id
  const service = await call(app, leoToken, 'POST', `/barbershops/${shopId}/services`, {
    name: 'Corte',
    priceCents: 5000,
    durationMinutes: 30,
  })
  const serviceId = serviceResponseSchema.parse(service.json()).service.id
  const leo = (await db.barberMembership.findFirstOrThrow({ where: { barbershopId: shopId } })).id
  await call(app, leoToken, 'PUT', `/barbershops/${shopId}/memberships/${leo}/services/${serviceId}`, {})
  await call(app, leoToken, 'POST', `/memberships/${leo}/availability`, {
    weekday: 1,
    startMinute: 540,
    endMinute: 720,
    validFrom: '2026-11-01',
  })
  return { shopId, serviceId, leo }
}

type Shop = Awaited<ReturnType<typeof navalha>>

const bookOnline = (app: App, token: string, shop: Shop, tipCents?: number) =>
  call(app, token, 'POST', `/barbershops/${shop.shopId}/appointments`, {
    serviceId: shop.serviceId,
    membershipId: shop.leo,
    startsAt: at('10:00'),
    paymentMethod: 'online',
    ...(tipCents === undefined ? {} : { tipCents }),
  })

const tenOClockFree = async (app: App, token: string, shop: Shop) => {
  const slots = slotsResponseSchema.parse(
    (await call(app, token, 'GET', `/barbershops/${shop.shopId}/services/${shop.serviceId}/slots?date=2026-11-30&membershipId=${shop.leo}`)).json(),
  )
  return slots.slots.some((slot) => slot.startsAt === new Date(at('10:00')).toISOString())
}

/** Evento como o Stripe envia: corpo JSON + cabeçalho `Stripe-Signature` (t=…,v1=HMAC-SHA256). */
function stripeWebhook(app: App, event: object, secret = webhookSecret) {
  const payload = JSON.stringify(event)
  const timestamp = Math.floor(Date.now() / 1000)
  const signature = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex')
  return app.inject({
    method: 'POST',
    url: '/webhooks/payments/stripe',
    payload,
    headers: { 'content-type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${signature}` },
  })
}

const sessionEvent = (id: string, type: string, paymentId: string, paymentStatus = 'paid') => ({
  id,
  object: 'event',
  type,
  data: {
    object: {
      id: 'cs_test_1',
      object: 'checkout.session',
      metadata: { paymentId },
      payment_status: paymentStatus,
      payment_intent: 'pi_test_1',
    },
  },
})

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE payment_events, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('agendar pagando online (R10, R16)', () => {
  it('nasce pendente, segura o horário e abre o Checkout com preço e gorjeta separados', async () => {
    const { gateway, calls } = fakeGateway()
    const app = await makeApp({ gateway })
    const shop = await navalha(app)
    const ze = await signUp(app, 'Zé', 'ze@exemplo.com')

    const response = await bookOnline(app, ze, shop, 500)

    expect(response.statusCode).toBe(201)
    const body = appointmentResponseSchema.parse(response.json())
    expect(body.appointment).toMatchObject({ status: 'pending', paymentMethod: 'online', priceCents: 5000 })
    const payment = await db.payment.findFirstOrThrow({ where: { appointmentId: body.appointment.id } })
    expect(body.checkoutUrl).toBe(`https://checkout.stripe.test/pay/${payment.id}`)
    expect(payment).toMatchObject({
      provider: 'stripe',
      status: 'pending',
      amountCents: 5000,
      tipCents: 500,
      providerSessionId: 'cs_test_1',
    })
    expect(calls[0]).toMatchObject({
      paymentId: payment.id,
      amountCents: 5000,
      tipCents: 500,
      successUrl: `${web}/pagamento/concluido?agendamento=${body.appointment.id}`,
      cancelUrl: `${web}/barbearias/${shop.shopId}/pagina`,
    })
    // ADR-0013: expira em 30 min (o provedor exige no mínimo 30; 1 min de folga).
    expect(calls[0]?.expiresAt.getTime()).toBe(clock.now().getTime() + 31 * 60_000)
    expect(await tenOClockFree(app, ze, shop)).toBe(false)
  })

  it('sem provedor configurado: 503, o agendamento é cancelado e o horário volta a ficar livre', async () => {
    const app = await makeApp({ gateway: null })
    const shop = await navalha(app)
    const ze = await signUp(app, 'Zé', 'ze@exemplo.com')

    const response = await bookOnline(app, ze, shop)

    expect(response.statusCode).toBe(503)
    expect(response.json()).toMatchObject({ error: 'PAYMENT_UNAVAILABLE' })
    expect((await db.appointment.findFirstOrThrow()).status).toBe('cancelled')
    expect(await tenOClockFree(app, ze, shop)).toBe(true)
  })

  it('provedor fora do ar: 503, pagamento falho e agendamento cancelado', async () => {
    const app = await makeApp({ gateway: fakeGateway({ fail: true }).gateway })
    const shop = await navalha(app)
    const ze = await signUp(app, 'Zé', 'ze@exemplo.com')

    expect((await bookOnline(app, ze, shop)).statusCode).toBe(503)
    expect((await db.payment.findFirstOrThrow()).status).toBe('failed')
    expect((await db.appointment.findFirstOrThrow()).status).toBe('cancelled')
  })

  it('gorjeta só no online e nunca negativa', async () => {
    const app = await makeApp({ gateway: fakeGateway().gateway })
    const shop = await navalha(app)
    const ze = await signUp(app, 'Zé', 'ze@exemplo.com')

    const onSite = await call(app, ze, 'POST', `/barbershops/${shop.shopId}/appointments`, {
      serviceId: shop.serviceId,
      startsAt: at('10:00'),
      paymentMethod: 'on_site',
      tipCents: 500,
    })
    expect(onSite.statusCode).toBe(400)
    expect((await bookOnline(app, ze, shop, -100)).statusCode).toBe(400)
    expect(await db.appointment.count()).toBe(0)
  })
})

describe('webhook do pagamento (R17; ADR-0007, ADR-0013)', () => {
  async function pendingOnline() {
    const app = await makeApp({ gateway: fakeGateway().gateway })
    const shop = await navalha(app)
    const ze = await signUp(app, 'Zé', 'ze@exemplo.com')
    const { appointment } = appointmentResponseSchema.parse((await bookOnline(app, ze, shop, 500)).json())
    const payment = await db.payment.findFirstOrThrow({ where: { appointmentId: appointment.id } })
    return { app, shop, ze, appointmentId: appointment.id, paymentId: payment.id }
  }

  it('CA12: pago → confirmado, pagamento pago com preço e gorjeta separados; repetir o evento não muda nada', async () => {
    const { app, appointmentId, paymentId } = await pendingOnline()
    const event = sessionEvent('evt_paid_1', 'checkout.session.completed', paymentId)

    const first = await stripeWebhook(app, event)
    expect(first.statusCode).toBe(200)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).toBe('confirmed')
    const paid = await db.payment.findUniqueOrThrow({ where: { id: paymentId } })
    expect(paid).toMatchObject({ status: 'paid', amountCents: 5000, tipCents: 500, providerPaymentId: 'pi_test_1' })
    expect(paid.paidAt).toEqual(clock.now())

    const again = await stripeWebhook(app, event)
    expect(again.statusCode).toBe(200)
    expect(await db.paymentEvent.count()).toBe(1)
    expect((await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).updatedAt).toEqual(paid.updatedAt)
  })

  it('CA12: sessão expirada → cancelado por expiração, pagamento expirado e horário livre de novo', async () => {
    const { app, shop, ze, appointmentId, paymentId } = await pendingOnline()

    const response = await stripeWebhook(app, sessionEvent('evt_exp_1', 'checkout.session.expired', paymentId, 'unpaid'))

    expect(response.statusCode).toBe(200)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).toBe('cancelled')
    expect((await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('expired')
    expect(await tenOClockFree(app, ze, shop)).toBe(true)
  })

  it('assinatura inválida → 400 e nada muda', async () => {
    const { app, appointmentId, paymentId } = await pendingOnline()

    const response = await stripeWebhook(app, sessionEvent('evt_x', 'checkout.session.completed', paymentId), 'whsec_outro')

    expect(response.statusCode).toBe(400)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).toBe('pending')
    expect(await db.paymentEvent.count()).toBe(0)
  })

  it('evento que não nos interessa → 200, registrado e sem efeito', async () => {
    const { app, appointmentId } = await pendingOnline()

    const response = await stripeWebhook(app, { id: 'evt_other', object: 'event', type: 'customer.created', data: { object: {} } })

    expect(response.statusCode).toBe(200)
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status).toBe('pending')
  })

  it('provedor desconhecido → 404; provedor sem chave configurada → 503', async () => {
    const app = await makeApp({ parser: false })

    expect((await app.inject({ method: 'POST', url: '/webhooks/payments/outro', payload: '{}', headers: { 'content-type': 'application/json' } })).statusCode).toBe(404)
    expect((await app.inject({ method: 'POST', url: '/webhooks/payments/stripe', payload: '{}', headers: { 'content-type': 'application/json' } })).statusCode).toBe(503)
  })
})
