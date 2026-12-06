import { createHmac } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  appointmentResponseSchema,
  barbershopChargesResponseSchema,
  chargeDisputeListResponseSchema,
  clientBlockListResponseSchema,
  barbershopResponseSchema,
  chargeCheckoutResponseSchema,
  outstandingChargesResponseSchema,
  serviceResponseSchema,
} from '@shavey/contracts'
import { buildApp } from '../../../app'
import { fixedClock, type Clock } from '../../../shared/clock'
import { createDb } from '../../../shared/db/prisma'
import { createAgendaModule, createAppointmentPaymentState, createAppointmentSummaries } from '../../agenda'
import { createNoticePublisher } from '../../avisos'
import { createBarbershopProfilesQuery, createBarbershopsModule, createBookingCatalog } from '../../barbearias'
import { createCommissionLedger } from '../../comissoes'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from '../../identidade'
import type { PaymentGateway } from '../app/ports'
import {
  createCancellationSettlement,
  createDebtCheck,
  createNoShowSettlement,
  createPaymentsModule,
  createStripeEventParser,
} from '../index'

const webhookSecret = 'whsec_test_shavey'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)
/** Segunda, 30/11/2026, em São Paulo. */
const at = (time: string) => `2026-11-30T${time}:00-03:00`
const sundayNight = fixedClock('2026-11-29T20:00:00-03:00')

/** Fronteira externa: o Stripe é falso; registra reembolsos e sessões encerradas. */
function fakeGateway(options: { failRefund?: boolean } = {}) {
  const refunds: Array<{ providerPaymentId: string; amountCents: number; idempotencyKey: string }> = []
  const expired: string[] = []
  const checkouts: Array<{ paymentId: string; amountCents: number; tipCents: number; successUrl: string }> = []
  const gateway: PaymentGateway = {
    provider: 'stripe',
    async createCheckout(request) {
      checkouts.push(request)
      return { providerSessionId: 'cs_test_1', checkoutUrl: `https://checkout.stripe.test/pay/${request.paymentId}` }
    },
    async refund(input) {
      if (options.failRefund) throw new Error('Stripe recusou o reembolso')
      refunds.push(input)
    },
    async expireCheckout(providerSessionId) {
      expired.push(providerSessionId)
    },
  }
  return { gateway, refunds, expired, checkouts }
}

async function makeApp(clock: Clock = sundayNight, gateway: PaymentGateway | null = null) {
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
        settlement: createCancellationSettlement({ db, clock, gateway }),
        noShows: createNoShowSettlement({ db, clock, gateway }),
        debts: createDebtCheck(db),
      }),
      createPaymentsModule({
        db,
        clock,
        parsers: { stripe: createStripeEventParser(webhookSecret) },
        appointments: createAppointmentPaymentState(db, clock),
        summaries: createAppointmentSummaries({ db, catalog: createBookingCatalog(db) }),
        requireUser: identity.requireUser,
        catalog: createBookingCatalog(db),
        users,
        gateway,
      }),
    ],
  })
}

type App = Awaited<ReturnType<typeof makeApp>>

function stripeWebhook(app: App, event: object) {
  const payload = JSON.stringify(event)
  const timestamp = Math.floor(Date.now() / 1000)
  const signature = createHmac('sha256', webhookSecret).update(`${timestamp}.${payload}`).digest('hex')
  return app.inject({
    method: 'POST',
    url: '/webhooks/payments/stripe',
    payload,
    headers: { 'content-type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${signature}` },
  })
}

const paidSession = (id: string, paymentId: string) => ({
  id,
  object: 'event',
  type: 'checkout.session.completed',
  data: {
    object: {
      id: 'cs_test_1',
      object: 'checkout.session',
      metadata: { paymentId },
      payment_status: 'paid',
      payment_intent: 'pi_test_charge',
    },
  },
})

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

/** Navalha: Léo faz Corte de R$ 50 na segunda das 09:00 às 12:00; Zé agenda pagando no local. */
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
  const appointmentId = appointmentResponseSchema.parse(
    (await call(app, ze, 'POST', `/barbershops/${shopId}/appointments`, {
      serviceId,
      membershipId,
      startsAt: at('10:00'),
      paymentMethod: 'on_site',
    })).json(),
  ).appointment.id
  const clientUserId = (await db.user.findUniqueOrThrow({ where: { email: 'ze@exemplo.com' } })).id
  return { leo, ze, ana, shopId, appointmentId, clientUserId }
}

/** Pagamento online do agendamento já no estado pedido (o fluxo do Checkout é testado no #49). */
async function onlinePayment(appointmentId: string, barbershopId: string, status: 'paid' | 'pending') {
  return db.payment.create({
    data: {
      barbershopId,
      appointmentId,
      provider: 'stripe',
      amountCents: 5000,
      tipCents: 500,
      status,
      providerSessionId: 'cs_test_1',
      providerPaymentId: status === 'paid' ? 'pi_test_1' : null,
      paidAt: status === 'paid' ? new Date(at('09:00')) : null,
    },
  })
}

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE notices, charge_disputes, client_blocks, payment_events, outstanding_charges, commission_entries, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('acerto do cancelamento (spec 004, R6, R7)', () => {
  it('CA5: pago online R$ 50 + R$ 5, 50% recuperável → reembolso de R$ 30; o mesmo acerto repetido não reembolsa de novo', async () => {
    const { shopId, appointmentId, clientUserId } = await scenario()
    const payment = await onlinePayment(appointmentId, shopId, 'paid')
    const { gateway, refunds } = fakeGateway()
    const settlement = createCancellationSettlement({ db, clock: sundayNight, gateway })
    const input = { appointmentId, barbershopId: shopId, clientUserId, refundableCents: 2500, retainedCents: 2500 }

    await settlement.settle(input)
    await settlement.settle(input)

    expect(refunds).toEqual([{ providerPaymentId: 'pi_test_1', amountCents: 3000, idempotencyKey: `refund-${payment.id}` }])
    expect(await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({
      status: 'refunded',
      refundedCents: 3000,
    })
    expect(await db.outstandingCharge.count()).toBe(0)
  })

  it('provedor recusa o reembolso: o pagamento continua pago e o erro aparece', async () => {
    const { shopId, appointmentId, clientUserId } = await scenario()
    const payment = await onlinePayment(appointmentId, shopId, 'paid')
    const settlement = createCancellationSettlement({ db, clock: sundayNight, gateway: fakeGateway({ failRefund: true }).gateway })

    await expect(
      settlement.settle({ appointmentId, barbershopId: shopId, clientUserId, refundableCents: 2500, retainedCents: 2500 }),
    ).rejects.toThrow('Stripe recusou')
    expect(await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({
      status: 'paid',
      refundedCents: null,
    })
  })

  it('CA6: não pago, cancelado com 1h antes → cobrança em aberto de R$ 50, uma só; 100% recuperável → nenhuma', async () => {
    const { shopId, appointmentId, clientUserId } = await scenario()
    const settlement = createCancellationSettlement({ db, clock: sundayNight, gateway: null })

    await settlement.settle({ appointmentId, barbershopId: shopId, clientUserId, refundableCents: 5000, retainedCents: 0 })
    expect(await db.outstandingCharge.count()).toBe(0)

    const lateInput = { appointmentId, barbershopId: shopId, clientUserId, refundableCents: 0, retainedCents: 5000 }
    await settlement.settle(lateInput)
    await settlement.settle(lateInput)

    expect(await db.outstandingCharge.findMany({ select: { amountCents: true, reason: true, status: true } })).toEqual([
      { amountCents: 5000, reason: 'late_cancellation', status: 'open' },
    ])
  })

  it('pela rota de cancelamento (#62): no local, cancelado 30 min antes → cobrança em aberto de R$ 50', async () => {
    const { ze, appointmentId } = await scenario()

    const cancel = await call(await makeApp(fixedClock(at('09:30'))), ze, 'POST', `/appointments/${appointmentId}/cancel`)

    expect(cancel.statusCode).toBe(200)
    expect(await db.outstandingCharge.findMany({ select: { amountCents: true, reason: true, status: true } })).toEqual([
      { amountCents: 5000, reason: 'late_cancellation', status: 'open' },
    ])
  })

  it('online ainda não pago: encerra a sessão no provedor, expira o pagamento e cobra a parte retida', async () => {
    const { shopId, appointmentId, clientUserId } = await scenario()
    const payment = await onlinePayment(appointmentId, shopId, 'pending')
    const { gateway, expired, refunds } = fakeGateway()

    await createCancellationSettlement({ db, clock: sundayNight, gateway }).settle({
      appointmentId,
      barbershopId: shopId,
      clientUserId,
      refundableCents: 0,
      retainedCents: 5000,
    })

    expect(expired).toEqual(['cs_test_1'])
    expect(refunds).toEqual([])
    expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('expired')
    expect(await db.outstandingCharge.count()).toBe(1)
  })
})

describe('não comparecimento (spec 004, R7)', () => {
  it('não compareceu sem pagamento → cobrança em aberto do preço congelado', async () => {
    const { leo, appointmentId } = await scenario()

    const response = await call(await makeApp(fixedClock(at('10:05'))), leo, 'POST', `/appointments/${appointmentId}/no-show`, {})

    expect(response.statusCode).toBe(200)
    expect(await db.outstandingCharge.findMany({ select: { amountCents: true, reason: true } })).toEqual([
      { amountCents: 5000, reason: 'no_show' },
    ])
  })

  it('não compareceu já pago online → nenhuma cobrança', async () => {
    const { leo, shopId, appointmentId } = await scenario()
    await onlinePayment(appointmentId, shopId, 'paid')

    await call(await makeApp(fixedClock(at('10:05'))), leo, 'POST', `/appointments/${appointmentId}/no-show`, {})

    expect(await db.outstandingCharge.count()).toBe(0)
  })
})

describe('cobranças em aberto do cliente (spec 004, R7)', () => {
  it('o cliente vê as suas (valor, barbearia e agendamento) e o total; outro usuário não vê', async () => {
    const { leo, ze, ana, appointmentId } = await scenario()
    await call(await makeApp(fixedClock(at('10:05'))), leo, 'POST', `/appointments/${appointmentId}/no-show`, {})
    const app = await makeApp(fixedClock(at('18:00')))

    const mine = outstandingChargesResponseSchema.parse((await call(app, ze, 'GET', '/me/outstanding-charges')).json())
    expect(mine.totalCents).toBe(5000)
    expect(mine.charges).toEqual([
      expect.objectContaining({
        amountCents: 5000,
        reason: 'no_show',
        barbershop: expect.objectContaining({ name: 'Navalha' }),
        appointment: { id: appointmentId, startsAt: new Date(at('10:00')).toISOString(), serviceName: 'Corte' },
      }),
    ])

    const others = outstandingChargesResponseSchema.parse((await call(app, ana, 'GET', '/me/outstanding-charges')).json())
    expect(others).toEqual({ charges: [], totalCents: 0 })
    expect((await app.inject({ method: 'GET', url: '/me/outstanding-charges' })).statusCode).toBe(401)
  })
})

describe('restrição por inadimplência e quitação (spec 004, R8, R9)', () => {
  /** Zé não comparece às 10:00; às 10:10 tenta agendar às 11:00 de novo. */
  async function owing() {
    const ctx = await scenario()
    const tenTen = await makeApp(fixedClock(at('10:10')))
    await call(tenTen, ctx.leo, 'POST', `/appointments/${ctx.appointmentId}/no-show`, {})
    const service = await db.service.findFirstOrThrow()
    const membership = await db.barberMembership.findFirstOrThrow()
    const bookAt = (app: App, time: string) =>
      call(app, ctx.ze, 'POST', `/barbershops/${ctx.shopId}/appointments`, {
        serviceId: service.id,
        membershipId: membership.id,
        startsAt: at(time),
        paymentMethod: 'on_site',
      })
    const chargeId = (await db.outstandingCharge.findFirstOrThrow()).id
    return { ...ctx, tenTen, bookAt, chargeId }
  }

  it('CA6: com cobrança em aberto, não agenda (erro com o valor e onde quitar); quitada no local, agenda na hora', async () => {
    const { leo, shopId, tenTen, bookAt, chargeId } = await owing()

    const blocked = await bookAt(tenTen, '11:00')
    expect(blocked.statusCode).toBe(403)
    expect(blocked.json()).toMatchObject({ error: 'CLIENT_HAS_OPEN_CHARGES', openChargesCents: 5000 })
    expect(blocked.json().message).toMatch(/R\$\s50,00.*Início/)

    const settled = await call(tenTen, leo, 'POST', `/barbershops/${shopId}/outstanding-charges/${chargeId}/settle`, { method: 'pix' })
    expect(settled.statusCode).toBe(200)
    expect(await db.payment.findFirstOrThrow({ where: { outstandingChargeId: chargeId } })).toMatchObject({
      provider: 'manual',
      onSiteMethod: 'pix',
      amountCents: 5000,
      status: 'paid',
    })

    expect((await bookAt(tenTen, '11:00')).statusCode).toBe(201)
  })

  it('quitar de novo dá erro; cliente ou gerente de outra barbearia não quitam no local (404)', async () => {
    const { leo, ze, ana, shopId, tenTen, chargeId } = await owing()
    const settle = (token: string) =>
      call(tenTen, token, 'POST', `/barbershops/${shopId}/outstanding-charges/${chargeId}/settle`, { method: 'cash' })

    expect((await settle(ze)).statusCode).toBe(404)
    expect((await settle(ana)).statusCode).toBe(404)
    expect((await settle(leo)).statusCode).toBe(200)
    expect((await settle(leo)).statusCode).toBe(409)
  })

  it('a barbearia lista as cobranças em aberto (gerente vê; outro usuário não vê nenhuma)', async () => {
    const { leo, ana, shopId, tenTen } = await owing()

    const asManager = barbershopChargesResponseSchema.parse(
      (await call(tenTen, leo, 'GET', `/barbershops/${shopId}/outstanding-charges`)).json(),
    )
    expect(asManager.charges).toEqual([expect.objectContaining({ amountCents: 5000, clientName: 'Zé', reason: 'no_show' })])

    const asOther = barbershopChargesResponseSchema.parse(
      (await call(tenTen, ana, 'GET', `/barbershops/${shopId}/outstanding-charges`)).json(),
    )
    expect(asOther.charges).toEqual([])
  })

  it('quitação online: Checkout da cobrança, o webhook quita (repetido não muda nada) e o cliente volta a agendar', async () => {
    const { ze, ana, tenTen, bookAt, chargeId } = await owing()
    const { gateway, checkouts } = fakeGateway()
    const app = await makeApp(fixedClock(at('10:10')), gateway)

    expect((await call(app, ana, 'POST', `/outstanding-charges/${chargeId}/checkout`)).statusCode).toBe(404)
    const response = await call(app, ze, 'POST', `/outstanding-charges/${chargeId}/checkout`)
    expect(response.statusCode).toBe(200)
    const { checkoutUrl } = chargeCheckoutResponseSchema.parse(response.json())
    const paymentId = checkouts[0]?.paymentId ?? ''
    expect(checkoutUrl).toContain(paymentId)
    expect(checkouts[0]).toMatchObject({ amountCents: 5000, tipCents: 0 })

    expect((await stripeWebhook(app, paidSession('evt_charge_1', paymentId))).statusCode).toBe(200)
    expect((await stripeWebhook(app, paidSession('evt_charge_1', paymentId))).statusCode).toBe(200)

    expect(await db.outstandingCharge.findUniqueOrThrow({ where: { id: chargeId } })).toMatchObject({ status: 'settled' })
    expect(await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).toMatchObject({ status: 'paid' })
    // O agendamento da cobrança continua como estava (não compareceu).
    expect((await db.appointment.findFirstOrThrow({ where: { outstandingCharge: { id: chargeId } } })).status).toBe('no_show')
    expect((await bookAt(tenTen, '11:00')).statusCode).toBe(201)
  })
})

describe('bloqueio manual (spec 004, R10, R11)', () => {
  /** Zé deve R$ 50 na Navalha (não compareceu); a Ana tem a Capital, com horário livre na segunda. */
  async function owingWithCapital() {
    const ctx = await scenario()
    const tenTen = await makeApp(fixedClock(at('10:10')))
    await call(tenTen, ctx.leo, 'POST', `/appointments/${ctx.appointmentId}/no-show`, {})
    const chargeId = (await db.outstandingCharge.findFirstOrThrow()).id

    const setup = await makeApp()
    const capitalId = barbershopResponseSchema.parse(
      (await call(setup, ctx.ana, 'POST', '/barbershops', {
        name: 'Capital',
        cep: '01310100',
        addressLine: 'Avenida Paulista',
        number: '900',
        neighborhood: 'Bela Vista',
        city: 'São Paulo',
        state: 'SP',
        alsoBarber: true,
      })).json(),
    ).barbershop.id
    const capitalService = serviceResponseSchema.parse(
      (await call(setup, ctx.ana, 'POST', `/barbershops/${capitalId}/services`, { name: 'Corte', priceCents: 4000, durationMinutes: 30 })).json(),
    ).service.id
    const anaMembership = (await db.barberMembership.findFirstOrThrow({ where: { barbershopId: capitalId } })).id
    await call(setup, ctx.ana, 'PUT', `/barbershops/${capitalId}/memberships/${anaMembership}/services/${capitalService}`, {})
    await call(setup, ctx.ana, 'POST', `/memberships/${anaMembership}/availability`, {
      weekday: 1,
      startMinute: 9 * 60,
      endMinute: 12 * 60,
      validFrom: '2026-11-01',
    })

    const navalhaService = (await db.service.findFirstOrThrow({ where: { barbershopId: ctx.shopId } })).id
    const navalhaMembership = (await db.barberMembership.findFirstOrThrow({ where: { barbershopId: ctx.shopId } })).id
    const book = (shop: 'navalha' | 'capital', time: string) =>
      call(tenTen, ctx.ze, 'POST', `/barbershops/${shop === 'navalha' ? ctx.shopId : capitalId}/appointments`, {
        serviceId: shop === 'navalha' ? navalhaService : capitalService,
        membershipId: shop === 'navalha' ? navalhaMembership : anaMembership,
        startsAt: at(time),
        paymentMethod: 'on_site',
      })
    const blocksUrl = `/barbershops/${ctx.shopId}/blocks`
    return { ...ctx, tenTen, chargeId, book, blocksUrl }
  }

  it('CA7: bloqueado pelo gerente da Navalha, quita, continua sem agendar lá, agenda na Capital, e a lista mostra a quitação', async () => {
    const { leo, shopId, tenTen, chargeId, book, blocksUrl } = await owingWithCapital()

    const blocked = await call(tenTen, leo, 'POST', blocksUrl, { chargeId, scope: 'barbershop' })
    expect(blocked.statusCode).toBe(201)
    await call(tenTen, leo, 'POST', `/barbershops/${shopId}/outstanding-charges/${chargeId}/settle`, { method: 'cash' })

    const atNavalha = await book('navalha', '11:00')
    expect(atNavalha.statusCode).toBe(403)
    expect(atNavalha.json()).toMatchObject({ error: 'CLIENT_BLOCKED' })
    expect((await book('capital', '11:00')).statusCode).toBe(201)

    const { blocks } = clientBlockListResponseSchema.parse((await call(tenTen, leo, 'GET', blocksUrl)).json())
    expect(blocks).toEqual([
      expect.objectContaining({ scope: 'barbershop', client: expect.objectContaining({ name: 'Zé' }), barber: null }),
    ])
    expect(blocks[0]?.chargeSettledAt).toBe(new Date(at('10:10')).toISOString())
  })

  it('desbloquear libera na hora', async () => {
    const { leo, shopId, tenTen, chargeId, book, blocksUrl } = await owingWithCapital()
    const block = await call(tenTen, leo, 'POST', blocksUrl, { chargeId, scope: 'barber' })
    expect(block.json()).toMatchObject({ block: { scope: 'barber', barber: { name: 'Léo' } } })
    await call(tenTen, leo, 'POST', `/barbershops/${shopId}/outstanding-charges/${chargeId}/settle`, { method: 'pix' })
    expect((await book('navalha', '11:00')).statusCode).toBe(403)

    const blockId = block.json().block.id as string
    expect((await call(tenTen, leo, 'DELETE', `${blocksUrl}/${blockId}`)).statusCode).toBe(204)

    expect((await book('navalha', '11:00')).statusCode).toBe(201)
  })

  it('só com cobrança em aberto, uma vez, e só por quem é da barbearia', async () => {
    const { leo, ze, ana, shopId, tenTen, chargeId, blocksUrl } = await owingWithCapital()

    expect((await call(tenTen, ana, 'POST', blocksUrl, { chargeId, scope: 'barbershop' })).statusCode).toBe(404)
    expect((await call(tenTen, ze, 'POST', blocksUrl, { chargeId, scope: 'barber' })).statusCode).toBe(404)
    expect((await call(tenTen, leo, 'POST', blocksUrl, { chargeId, scope: 'barbershop' })).statusCode).toBe(201)
    expect((await call(tenTen, leo, 'POST', blocksUrl, { chargeId, scope: 'barbershop' })).statusCode).toBe(409)

    // Com a cobrança quitada, um bloqueio novo não pode mais nascer dela.
    await call(tenTen, leo, 'POST', `/barbershops/${shopId}/outstanding-charges/${chargeId}/settle`, { method: 'card' })
    const late = await call(tenTen, leo, 'POST', blocksUrl, { chargeId, scope: 'barber' })
    expect(late.statusCode).toBe(409)
    expect(late.json()).toMatchObject({ error: 'NO_OPEN_CHARGE' })

    const asOther = clientBlockListResponseSchema.parse((await call(tenTen, ana, 'GET', blocksUrl)).json())
    expect(asOther.blocks).toEqual([])
  })
})

describe('contestação (spec 004, R12)', () => {
  /** Zé deve R$ 50 na Navalha (não compareceu às 10:00) e diz que pagou em dinheiro. */
  async function disputed() {
    const ctx = await scenario()
    const tenTen = await makeApp(fixedClock(at('10:10')))
    await call(tenTen, ctx.leo, 'POST', `/appointments/${ctx.appointmentId}/no-show`, {})
    const chargeId = (await db.outstandingCharge.findFirstOrThrow()).id
    const opened = await call(tenTen, ctx.ze, 'POST', `/outstanding-charges/${chargeId}/disputes`, { note: 'Paguei em dinheiro ao Léo.' })
    const disputeId = opened.json().dispute?.id as string
    const service = await db.service.findFirstOrThrow()
    const membership = await db.barberMembership.findFirstOrThrow()
    const bookAgain = () =>
      call(tenTen, ctx.ze, 'POST', `/barbershops/${ctx.shopId}/appointments`, {
        serviceId: service.id,
        membershipId: membership.id,
        startsAt: at('11:00'),
        paymentMethod: 'on_site',
      })
    const decide = (token: string, action: 'accept' | 'reject', body: object = {}) =>
      call(tenTen, token, 'POST', `/barbershops/${ctx.shopId}/disputes/${disputeId}/${action}`, body)
    return { ...ctx, tenTen, chargeId, opened, disputeId, bookAgain, decide }
  }

  it('CA8: o gerente aceita → pagamento registrado, cobrança quitada e a restrição cai', async () => {
    const { leo, ze, shopId, tenTen, chargeId, opened, bookAgain, decide } = await disputed()
    expect(opened.statusCode).toBe(201)
    expect((await bookAgain()).statusCode).toBe(403)

    const list = chargeDisputeListResponseSchema.parse((await call(tenTen, leo, 'GET', `/barbershops/${shopId}/disputes`)).json())
    expect(list.disputes).toEqual([
      expect.objectContaining({
        status: 'open',
        note: 'Paguei em dinheiro ao Léo.',
        client: expect.objectContaining({ name: 'Zé' }),
        charge: expect.objectContaining({ id: chargeId, amountCents: 5000 }),
      }),
    ])

    const accepted = await decide(leo, 'accept', { method: 'cash' })
    expect(accepted.statusCode).toBe(200)
    expect(accepted.json()).toMatchObject({ dispute: { status: 'accepted' } })
    expect(await db.outstandingCharge.findUniqueOrThrow({ where: { id: chargeId } })).toMatchObject({ status: 'settled' })
    expect(await db.payment.findFirstOrThrow({ where: { outstandingChargeId: chargeId } })).toMatchObject({
      provider: 'manual',
      onSiteMethod: 'cash',
      amountCents: 5000,
    })
    expect((await bookAgain()).statusCode).toBe(201)
    expect((await decide(leo, 'accept', { method: 'cash' })).statusCode).toBe(409)
    expect(outstandingChargesResponseSchema.parse((await call(tenTen, ze, 'GET', '/me/outstanding-charges')).json()).charges).toEqual([])
  })

  it('CA8: o gerente recusa → a cobrança continua; o cliente vê a recusa e pode contestar de novo', async () => {
    const { leo, ze, tenTen, chargeId, bookAgain, decide } = await disputed()

    expect((await decide(leo, 'reject')).json()).toMatchObject({ dispute: { status: 'rejected' } })

    expect(await db.outstandingCharge.findUniqueOrThrow({ where: { id: chargeId } })).toMatchObject({ status: 'open' })
    expect((await bookAgain()).statusCode).toBe(403)
    const mine = outstandingChargesResponseSchema.parse((await call(tenTen, ze, 'GET', '/me/outstanding-charges')).json())
    expect(mine.charges[0]?.dispute).toMatchObject({ status: 'rejected' })
    expect((await call(tenTen, ze, 'POST', `/outstanding-charges/${chargeId}/disputes`, {})).statusCode).toBe(201)
  })

  it('só o cliente abre, uma aberta por vez; só o gerente da barbearia vê e decide', async () => {
    const { ze, ana, shopId, tenTen, chargeId, decide } = await disputed()

    expect((await call(tenTen, ze, 'POST', `/outstanding-charges/${chargeId}/disputes`, {})).statusCode).toBe(409)
    expect((await call(tenTen, ana, 'POST', `/outstanding-charges/${chargeId}/disputes`, {})).statusCode).toBe(404)
    expect((await call(tenTen, ze, 'GET', `/barbershops/${shopId}/disputes`)).statusCode).toBe(403)
    expect((await call(tenTen, ana, 'GET', `/barbershops/${shopId}/disputes`)).statusCode).toBe(403)
    expect((await decide(ze, 'accept', { method: 'pix' })).statusCode).toBe(404)
    expect((await decide(ana, 'reject')).statusCode).toBe(404)
    expect(await db.outstandingCharge.findUniqueOrThrow({ where: { id: chargeId } })).toMatchObject({ status: 'open' })
  })
})
