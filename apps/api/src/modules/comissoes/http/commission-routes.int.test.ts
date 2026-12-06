import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  barbershopResponseSchema,
  commissionActivationListResponseSchema,
  commissionActivationResponseSchema,
  commissionActivationsResponseSchema,
  commissionRuleListResponseSchema,
  commissionRuleResponseSchema,
  sentInvitationResponseSchema,
  serviceResponseSchema,
} from '@shavey/contracts'
import { buildApp } from '../../../app'
import { fixedClock, type Clock } from '../../../shared/clock'
import { createDb } from '../../../shared/db/prisma'
import {
  createBarbershopProfilesQuery,
  createBarbershopsModule,
  createCommissionCatalog,
} from '../../barbearias'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from '../../identidade'
import { createAttendanceCounts, createReviewRatings } from '../../agenda'
import { createPaymentTips } from '../../pagamentos'
import { createCommissionsModule } from '../index'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)
/** Hoje, em São Paulo: 2026-12-01. */
const december = fixedClock('2026-12-01T10:00:00-03:00')

async function makeApp(clock: Clock = december) {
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

function call(app: App, token: string, method: 'GET' | 'POST', url: string, payload?: unknown) {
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

async function logIn(app: App, email: string) {
  const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'segredo123' } })
  return response.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? ''
}

/** Navalha: Léo é gerente e barbeiro; Bia entra por convite; serviço Corte. */
async function navalha(app: App) {
  const leoToken = await signUp(app, 'Léo', 'leo@exemplo.com')
  const created = await call(app, leoToken, 'POST', '/barbershops', {
    name: 'Navalha',
    cep: '01310100',
    addressLine: 'Avenida Paulista',
    number: '1578',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    alsoBarber: true,
  })
  const barbershopId = barbershopResponseSchema.parse(created.json()).barbershop.id
  const service = await call(app, leoToken, 'POST', `/barbershops/${barbershopId}/services`, {
    name: 'Corte',
    priceCents: 5000,
    durationMinutes: 30,
  })
  const serviceId = serviceResponseSchema.parse(service.json()).service.id

  const biaToken = await signUp(app, 'Bia', 'bia@exemplo.com')
  const invitation = sentInvitationResponseSchema.parse(
    (await call(app, leoToken, 'POST', `/barbershops/${barbershopId}/invitations`, {
      email: 'bia@exemplo.com',
      kind: 'barber',
    })).json(),
  ).invitation
  await call(app, biaToken, 'POST', `/invitations/${invitation.id}/accept`)

  const memberships = await db.barberMembership.findMany({ where: { barbershopId }, select: { id: true, user: { select: { email: true } } } })
  const idOf = (email: string) => memberships.find((m) => m.user.email === email)?.id ?? ''
  return {
    leoToken,
    biaToken,
    barbershopId,
    serviceId,
    leo: idOf('leo@exemplo.com'),
    bia: idOf('bia@exemplo.com'),
    rulesUrl: `/barbershops/${barbershopId}/commission-rules`,
  }
}

type Shop = Awaited<ReturnType<typeof navalha>>

const percent = (name: string, percentageBp: number, extra: object = {}) => ({ name, kind: 'percentage', percentageBp, ...extra })

async function addRule(app: App, shop: Shop, payload: object) {
  const response = await call(app, shop.leoToken, 'POST', shop.rulesUrl, payload)
  return commissionRuleResponseSchema.parse(response.json()).rule
}

const activate = (app: App, shop: Shop, ruleId: string, membershipIds: string[], startsOn: string) =>
  call(app, shop.leoToken, 'POST', `${shop.rulesUrl}/${ruleId}/activations`, { membershipIds, startsOn })

const activationsOf = async (app: App, shop: Shop, membershipId: string) =>
  commissionActivationListResponseSchema.parse(
    (await call(app, shop.leoToken, 'GET', `/barbershops/${shop.barbershopId}/memberships/${membershipId}/commission-activations`)).json(),
  ).activations

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE commission_activations, commission_rules, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('catálogo de regras (R18)', () => {
  it('o gerente cadastra regra geral, por serviço e de período; a lista mostra escopo e duração', async () => {
    const app = await makeApp()
    const shop = await navalha(app)

    expect(await addRule(app, shop, percent('Padrão 40%', 4000))).toMatchObject({
      name: 'Padrão 40%',
      service: null,
      durationDays: null,
      terms: { kind: 'percentage', percentageBp: 4000 },
    })
    expect(await addRule(app, shop, percent('Fim de ano 50%', 5000, { durationDays: 31 }))).toMatchObject({
      durationDays: 31,
    })
    expect(await addRule(app, shop, { name: 'Corte fixo', kind: 'fixed', fixedCents: 1500, serviceId: shop.serviceId })).toMatchObject({
      service: { id: shop.serviceId, name: 'Corte' },
      terms: { kind: 'fixed', fixedCents: 1500 },
    })

    const list = commissionRuleListResponseSchema.parse((await call(app, shop.leoToken, 'GET', shop.rulesUrl)).json())
    expect(list.rules.map((rule) => rule.name)).toEqual(['Corte fixo', 'Fim de ano 50%', 'Padrão 40%'])
  })

  it('escalonada guarda as faixas; termos e nome inválidos voltam com erro no campo', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const tiers = [
      { upToCents: 300000, percentageBp: 4000 },
      { upToCents: null, percentageBp: 5000 },
    ]

    expect((await addRule(app, shop, { name: 'Escalonada', kind: 'tiered', tiers })).terms).toEqual({ kind: 'tiered', tiers })

    const blank = await call(app, shop.leoToken, 'POST', shop.rulesUrl, percent('   ', 4000))
    expect(blank.statusCode).toBe(400)
    const duration = await call(app, shop.leoToken, 'POST', shop.rulesUrl, percent('X', 4000, { durationDays: 0 }))
    expect(duration.statusCode).toBe(400)
    expect(await db.commissionRule.count()).toBe(1)
  })

  it('#82: regra com dias da semana guarda os dias em ordem; dia inválido volta com erro no campo', async () => {
    const app = await makeApp()
    const shop = await navalha(app)

    expect(await addRule(app, shop, percent('Fim de semana 45%', 4500, { weekdays: [6, 0] }))).toMatchObject({
      weekdays: [0, 6],
    })
    expect((await addRule(app, shop, percent('Padrão 40%', 4000))).weekdays).toEqual([])

    const invalid = await call(app, shop.leoToken, 'POST', shop.rulesUrl, percent('X', 4000, { weekdays: [7] }))
    expect(invalid.statusCode).toBe(400)
    expect(invalid.json()).toMatchObject({ fields: { weekdays: expect.any(String) } })
    expect(await db.commissionRule.count()).toBe(2)
  })

  it('regra por serviço só para serviço desta barbearia', async () => {
    const app = await makeApp()
    const shop = await navalha(app)

    const response = await call(app, shop.leoToken, 'POST', shop.rulesUrl, {
      ...percent('De outra', 4000),
      serviceId: '11111111-1111-4111-8111-111111111111',
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: 'SERVICE_NOT_FOUND', fields: { serviceId: expect.any(String) } })
  })
})

describe('ativação por barbeiro (R18a; ADR-0025)', () => {
  it('CA13b: ativa a mesma regra para Léo e Bia de uma vez; cada um tem a ativação no histórico', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const rule = await addRule(app, shop, percent('Padrão 40%', 4000))

    const response = await activate(app, shop, rule.id, [shop.leo, shop.bia], '2026-12-01')

    expect(response.statusCode).toBe(201)
    const { activations } = commissionActivationsResponseSchema.parse(response.json())
    expect(activations.map((activation) => activation.barber.name).sort()).toEqual(['Bia', 'Léo'])
    expect(activations.every((activation) => activation.rule.id === rule.id && activation.effective)).toBe(true)
    expect((await activationsOf(app, shop, shop.leo))).toHaveLength(1)
    expect((await activationsOf(app, shop, shop.bia))).toHaveLength(1)
  })

  it('a duração define o fim: 31 dias a partir de 01/12 termina em 31/12', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const rule = await addRule(app, shop, percent('Fim de ano 50%', 5000, { durationDays: 31 }))

    await activate(app, shop, rule.id, [shop.leo], '2026-12-01')

    expect(await activationsOf(app, shop, shop.leo)).toMatchObject([
      { startsOn: '2026-12-01', endsOn: '2026-12-31', status: 'active', effective: true },
    ])
  })

  it('CA13: em dezembro vale a de fim de ano; em janeiro a padrão volta sozinha, sem mexer em nada', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const padrao = await addRule(app, shop, percent('Padrão 40%', 4000))
    const fimDeAno = await addRule(app, shop, percent('Fim de ano 50%', 5000, { durationDays: 31 }))
    await activate(app, shop, padrao.id, [shop.leo], '2026-12-01')
    await activate(app, shop, fimDeAno.id, [shop.leo], '2026-12-01')

    const inDecember = await activationsOf(app, shop, shop.leo)
    expect(inDecember.find((activation) => activation.rule.id === fimDeAno.id)).toMatchObject({ effective: true })
    expect(inDecember.find((activation) => activation.rule.id === padrao.id)).toMatchObject({ effective: false, status: 'active' })

    // Outro relógio: a sessão do cadastro (7 dias) não vale mais em janeiro, então entra de novo.
    const january = await makeApp(fixedClock('2027-01-05T10:00:00-03:00'))
    const inJanuary = await activationsOf(january, { ...shop, leoToken: await logIn(january, 'leo@exemplo.com') }, shop.leo)
    expect(inJanuary.find((activation) => activation.rule.id === fimDeAno.id)).toMatchObject({ effective: false, status: 'ended' })
    expect(inJanuary.find((activation) => activation.rule.id === padrao.id)).toMatchObject({ effective: true, status: 'active' })
  })

  it('a regra do serviço vence a geral no mesmo dia (escopos diferentes, as duas valem)', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const geral = await addRule(app, shop, percent('Padrão 40%', 4000))
    const doCorte = await addRule(app, shop, { name: 'Corte fixo', kind: 'fixed', fixedCents: 1500, serviceId: shop.serviceId })
    await activate(app, shop, geral.id, [shop.leo], '2026-12-01')
    await activate(app, shop, doCorte.id, [shop.leo], '2026-12-01')

    // Cada escopo tem a sua vigente: o atendimento de Corte usa a do serviço; os outros, a geral.
    expect((await activationsOf(app, shop, shop.leo)).filter((activation) => activation.effective)).toHaveLength(2)
  })

  it('CA13e (#82): "Terça 50%" vale na terça; na quarta volta a "Padrão 40%"', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const padrao = await addRule(app, shop, percent('Padrão 40%', 4000))
    const terca = await addRule(app, shop, percent('Terça 50%', 5000, { weekdays: [2] }))
    await activate(app, shop, padrao.id, [shop.leo], '2026-12-01')
    await activate(app, shop, terca.id, [shop.leo], '2026-12-01')

    // 01/12/2026 é terça.
    const onTuesday = await activationsOf(app, shop, shop.leo)
    expect(onTuesday.find((activation) => activation.rule.id === terca.id)).toMatchObject({ effective: true })
    expect(onTuesday.find((activation) => activation.rule.id === padrao.id)).toMatchObject({ effective: false })

    const wednesday = await makeApp(fixedClock('2026-12-02T10:00:00-03:00'))
    const onWednesday = await activationsOf(wednesday, shop, shop.leo)
    expect(onWednesday.find((activation) => activation.rule.id === terca.id)).toMatchObject({ effective: false, status: 'active' })
    expect(onWednesday.find((activation) => activation.rule.id === padrao.id)).toMatchObject({ effective: true })
  })

  it('encerrar antes do previsto, e ativar a mesma regra de novo depois', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const rule = await addRule(app, shop, percent('Fim de ano 50%', 5000, { durationDays: 31 }))
    await activate(app, shop, rule.id, [shop.leo], '2026-12-01')
    const [activation] = await activationsOf(app, shop, shop.leo)

    const ended = await call(app, shop.leoToken, 'POST', `/barbershops/${shop.barbershopId}/commission-activations/${activation?.id}/end`, {
      endsOn: '2026-12-10',
    })
    expect(ended.statusCode).toBe(200)
    expect(commissionActivationResponseSchema.parse(ended.json()).activation.endsOn).toBe('2026-12-10')

    const again = await activate(app, shop, rule.id, [shop.leo], '2026-12-20')
    expect(again.statusCode).toBe(201)
    expect(await activationsOf(app, shop, shop.leo)).toHaveLength(2)
  })

  it('não encerra no passado nem estende; ativação começa hoje ou depois', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const rule = await addRule(app, shop, percent('Fim de ano 50%', 5000, { durationDays: 31 }))
    await activate(app, shop, rule.id, [shop.leo], '2026-12-01')
    const [activation] = await activationsOf(app, shop, shop.leo)
    const endUrl = `/barbershops/${shop.barbershopId}/commission-activations/${activation?.id}/end`

    expect((await call(app, shop.leoToken, 'POST', endUrl, { endsOn: '2026-11-30' })).json()).toMatchObject({ error: 'END_IN_PAST' })
    expect((await call(app, shop.leoToken, 'POST', endUrl, { endsOn: '2027-01-15' })).json()).toMatchObject({ error: 'CANNOT_EXTEND' })

    const past = await activate(app, shop, rule.id, [shop.leo], '2026-11-30')
    expect(past.statusCode).toBe(400)
    expect(past.json()).toMatchObject({ error: 'START_IN_PAST', fields: { startsOn: expect.any(String) } })
  })

  it('vínculo de outra barbearia na ativação em lote: 404 e nada é gravado', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const rule = await addRule(app, shop, percent('Padrão 40%', 4000))

    const response = await activate(app, shop, rule.id, [shop.leo, '11111111-1111-4111-8111-111111111111'], '2026-12-01')

    expect(response.statusCode).toBe(404)
    expect(response.json()).toMatchObject({ error: 'MEMBERSHIP_NOT_FOUND' })
    expect(await db.commissionActivation.count()).toBe(0)
  })
})

describe('autorização (skill seguranca-authz)', () => {
  it('só gerente desta barbearia: barbeiro da casa e gerente de outra recebem 403', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const other = await signUp(app, 'Outro', 'outro@exemplo.com')
    await call(app, other, 'POST', '/barbershops', {
      name: 'Outra',
      cep: '01310100',
      addressLine: 'Rua A',
      number: '1',
      neighborhood: 'Centro',
      city: 'São Paulo',
      state: 'SP',
    })

    for (const token of [shop.biaToken, other]) {
      expect((await call(app, token, 'GET', shop.rulesUrl)).statusCode).toBe(403)
      expect((await call(app, token, 'POST', shop.rulesUrl, percent('X', 4000))).statusCode).toBe(403)
    }
    expect(await db.commissionRule.count()).toBe(0)
  })

  it('o barbeiro vê as próprias ativações; o gerente e os demais recebem 404 nessa rota', async () => {
    const app = await makeApp()
    const shop = await navalha(app)
    const rule = await addRule(app, shop, percent('Padrão 40%', 4000))
    await activate(app, shop, rule.id, [shop.bia], '2026-12-01')
    const stranger = await signUp(app, 'Estranho', 'estranho@exemplo.com')
    const ownUrl = `/memberships/${shop.bia}/commission-activations`

    const own = await call(app, shop.biaToken, 'GET', ownUrl)
    expect(own.statusCode).toBe(200)
    expect(commissionActivationListResponseSchema.parse(own.json()).activations).toMatchObject([
      { rule: { name: 'Padrão 40%' }, effective: true },
    ])

    for (const token of [shop.leoToken, stranger]) {
      expect((await call(app, token, 'GET', ownUrl)).statusCode).toBe(404)
    }
  })

  it('sem sessão: 401', async () => {
    const app = await makeApp()
    expect((await call(app, 'inventado', 'GET', '/memberships/11111111-1111-4111-8111-111111111111/commission-activations')).statusCode).toBe(401)
  })
})
