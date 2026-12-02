import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  barbershopResponseSchema,
  commissionRuleListResponseSchema,
  commissionRuleResponseSchema,
  serviceResponseSchema,
} from '@shavey/contracts'
import { buildApp } from '../../../app'
import { fixedClock } from '../../../shared/clock'
import { createDb } from '../../../shared/db/prisma'
import { createBarbershopProfilesQuery, createBarbershopsModule, createCommissionCatalog } from '../../barbearias'
import { createIdentityModule, createUserDirectory, SESSION_COOKIE } from '../../identidade'
import { createCommissionsModule } from '../index'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)
/** Hoje, em São Paulo: 2026-12-01. */
const clock = fixedClock('2026-12-01T10:00:00-03:00')

async function makeApp() {
  const identity = createIdentityModule({
    db,
    clock,
    profiles: createBarbershopProfilesQuery(db),
    authRateLimit: { max: 1000, timeWindow: '1 minute' },
  })
  return buildApp({
    probe: { isUp: async () => true },
    errorReporter: { capture() {}, async flush() {} },
    version: 'test',
    modules: [
      identity,
      createBarbershopsModule({ db, clock, requireUser: identity.requireUser, users: createUserDirectory(db) }),
      createCommissionsModule({ db, clock, requireUser: identity.requireUser, catalog: createCommissionCatalog(db) }),
    ],
  })
}

type App = Awaited<ReturnType<typeof makeApp>>

async function signUp(app: App, email: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/auth/signup',
    payload: { name: email.split('@')[0], email, phone: '11987654321', password: 'segredo123' },
  })
  return response.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? ''
}

function call(app: App, token: string, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown) {
  return app.inject({ method, url, payload: payload as object, cookies: { [SESSION_COOKIE]: token } })
}

/** Gerente (que também atende) com a barbearia, o serviço Corte e um barbeiro vinculado. */
async function setUp(app: App) {
  const manager = await signUp(app, 'ze@exemplo.com')
  const created = await call(app, manager, 'POST', '/barbershops', {
    name: 'Navalha',
    cep: '01310100',
    street: 'Avenida Paulista',
    number: '1578',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    alsoBarber: true,
  })
  const shopId = barbershopResponseSchema.parse(created.json()).barbershop.id
  const service = await call(app, manager, 'POST', `/barbershops/${shopId}/services`, {
    name: 'Corte',
    priceCents: 4500,
    durationMinutes: 30,
  })
  const serviceId = serviceResponseSchema.parse(service.json()).service.id

  const barber = await signUp(app, 'leo@exemplo.com')
  const [barberUser, managerUser] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { email: 'leo@exemplo.com' } }),
    db.user.findUniqueOrThrow({ where: { email: 'ze@exemplo.com' } }),
  ])
  const membership = await db.barberMembership.create({
    data: {
      barbershopId: shopId,
      userId: barberUser.id,
      approvedByUserId: managerUser.id,
      hiredAt: clock.now(),
      isExclusive: false,
      acceptsAppointments: true,
      isActive: true,
    },
  })
  const rulesUrl = `/barbershops/${shopId}/memberships/${membership.id}/commission-rules`
  return { manager, barber, shopId, serviceId, membershipId: membership.id, rulesUrl }
}

const percent40 = { kind: 'percentage', percentageBp: 4000, validFrom: '2026-12-01' }

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE commission_rules, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
})

afterAll(async () => {
  await db.$disconnect()
})

describe('regras de comissão do vínculo (R18)', () => {
  it('gerente cria regra geral, por serviço e escalonada; a lista mostra serviço e situação', async () => {
    const app = await makeApp()
    const { manager, serviceId, rulesUrl } = await setUp(app)

    expect((await call(app, manager, 'POST', rulesUrl, percent40)).statusCode).toBe(201)
    const fixed = await call(app, manager, 'POST', rulesUrl, {
      kind: 'fixed',
      fixedCents: 1500,
      serviceId,
      validFrom: '2026-12-10',
    })
    expect(fixed.statusCode).toBe(201)
    expect(commissionRuleResponseSchema.parse(fixed.json()).rule).toMatchObject({
      service: { id: serviceId, name: 'Corte' },
      terms: { kind: 'fixed', fixedCents: 1500 },
      validFrom: '2026-12-10',
      validUntil: null,
      status: 'scheduled',
    })

    const list = commissionRuleListResponseSchema.parse((await call(app, manager, 'GET', rulesUrl)).json())
    expect(list.rules.map((rule) => [rule.terms.kind, rule.status])).toEqual([
      ['fixed', 'scheduled'],
      ['percentage', 'active'],
    ])
  })

  it('escalonada guarda as faixas', async () => {
    const app = await makeApp()
    const { manager, serviceId, rulesUrl } = await setUp(app)
    const tiers = [
      { upToCents: 300000, percentageBp: 4000 },
      { upToCents: null, percentageBp: 5000 },
    ]

    const created = await call(app, manager, 'POST', rulesUrl, { kind: 'tiered', tiers, serviceId, validFrom: '2026-12-01' })

    expect(commissionRuleResponseSchema.parse(created.json()).rule.terms).toEqual({ kind: 'tiered', tiers })
  })

  it('CA13: outra regra geral com vigência que se cruza dá erro, e nada é gravado', async () => {
    const app = await makeApp()
    const { manager, rulesUrl } = await setUp(app)
    await call(app, manager, 'POST', rulesUrl, percent40)

    const overlapping = await call(app, manager, 'POST', rulesUrl, { ...percent40, percentageBp: 5000, validFrom: '2026-12-15' })

    expect(overlapping.statusCode).toBe(409)
    expect(overlapping.json()).toMatchObject({ error: 'OVERLAPPING_RULE' })
    expect(await db.commissionRule.count()).toBe(1)
  })

  it('o banco também barra a sobreposição no mesmo escopo (EXCLUDE), mas aceita geral + serviço', async () => {
    const app = await makeApp()
    const { shopId, serviceId, membershipId } = await setUp(app)
    const row = { barbershopId: shopId, membershipId, kind: 'percentage' as const, percentageBp: 4000, validFrom: new Date('2026-12-01T00:00:00Z') }
    await db.commissionRule.create({ data: row })
    await db.commissionRule.create({ data: { ...row, serviceId } })

    await expect(db.commissionRule.create({ data: { ...row, validFrom: new Date('2026-12-20T00:00:00Z') } })).rejects.toThrow()
  })

  it('termos e vigência inválidos voltam com erro no campo', async () => {
    const app = await makeApp()
    const { manager, rulesUrl } = await setUp(app)

    const past = await call(app, manager, 'POST', rulesUrl, { ...percent40, validFrom: '2026-11-30' })
    expect(past.statusCode).toBe(400)
    expect(past.json()).toMatchObject({ error: 'START_IN_PAST', fields: { validFrom: expect.any(String) } })

    const tiers = await call(app, manager, 'POST', rulesUrl, {
      kind: 'tiered',
      tiers: [{ upToCents: 300000, percentageBp: 4000 }],
      validFrom: '2026-12-01',
    })
    expect(tiers.json()).toMatchObject({ error: 'INVALID_TIERS' })

    const percentage = await call(app, manager, 'POST', rulesUrl, { ...percent40, percentageBp: 10001 })
    expect(percentage.statusCode).toBe(400)
  })

  it('regra por serviço só para serviço desta barbearia', async () => {
    const app = await makeApp()
    const { manager, rulesUrl } = await setUp(app)

    const response = await call(app, manager, 'POST', rulesUrl, {
      ...percent40,
      serviceId: '11111111-1111-4111-8111-111111111111',
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: 'SERVICE_NOT_FOUND' })
  })
})

describe('encerrar e excluir (decisão de 01/12: regra não é editada)', () => {
  it('encerra hoje e cria a seguinte a partir de amanhã', async () => {
    const app = await makeApp()
    const { manager, rulesUrl } = await setUp(app)
    const { rule } = commissionRuleResponseSchema.parse((await call(app, manager, 'POST', rulesUrl, percent40)).json())

    const ended = await call(app, manager, 'POST', `${rulesUrl}/${rule.id}/end`, { validUntil: '2026-12-01' })
    expect(ended.statusCode).toBe(200)
    expect(commissionRuleResponseSchema.parse(ended.json()).rule.validUntil).toBe('2026-12-01')

    const next = await call(app, manager, 'POST', rulesUrl, { ...percent40, percentageBp: 4500, validFrom: '2026-12-02' })
    expect(next.statusCode).toBe(201)
  })

  it('não encerra no passado nem estende', async () => {
    const app = await makeApp()
    const { manager, rulesUrl } = await setUp(app)
    const { rule } = commissionRuleResponseSchema.parse(
      (await call(app, manager, 'POST', rulesUrl, { ...percent40, validUntil: '2026-12-20' })).json(),
    )

    expect((await call(app, manager, 'POST', `${rulesUrl}/${rule.id}/end`, { validUntil: '2026-11-30' })).json()).toMatchObject({
      error: 'END_IN_PAST',
    })
    expect((await call(app, manager, 'POST', `${rulesUrl}/${rule.id}/end`, { validUntil: '2026-12-25' })).json()).toMatchObject({
      error: 'CANNOT_EXTEND',
    })
  })

  it('regra que já começou não é excluída (encerra-se)', async () => {
    const app = await makeApp()
    const { manager, rulesUrl } = await setUp(app)
    const started = commissionRuleResponseSchema.parse((await call(app, manager, 'POST', rulesUrl, percent40)).json()).rule

    const blocked = await call(app, manager, 'DELETE', `${rulesUrl}/${started.id}`)
    expect(blocked.statusCode).toBe(409)
    expect(blocked.json()).toMatchObject({ error: 'RULE_ALREADY_STARTED' })
  })

  it('regra futura é excluída', async () => {
    const app = await makeApp()
    const { manager, rulesUrl } = await setUp(app)
    const { rule } = commissionRuleResponseSchema.parse(
      (await call(app, manager, 'POST', rulesUrl, { ...percent40, validFrom: '2027-01-01' })).json(),
    )

    expect((await call(app, manager, 'DELETE', `${rulesUrl}/${rule.id}`)).statusCode).toBe(204)
    expect(await db.commissionRule.count()).toBe(0)
  })
})

describe('autorização (skill seguranca-authz)', () => {
  it('só gerente desta barbearia: barbeiro da casa e gerente de outra recebem 403', async () => {
    const app = await makeApp()
    const { barber, rulesUrl } = await setUp(app)
    const other = await signUp(app, 'outro@exemplo.com')
    await call(app, other, 'POST', '/barbershops', {
      name: 'Outra',
      cep: '01310100',
      street: 'Rua A',
      number: '1',
      neighborhood: 'Centro',
      city: 'São Paulo',
      state: 'SP',
    })

    for (const token of [barber, other]) {
      expect((await call(app, token, 'GET', rulesUrl)).statusCode).toBe(403)
      expect((await call(app, token, 'POST', rulesUrl, percent40)).statusCode).toBe(403)
    }
    expect(await db.commissionRule.count()).toBe(0)
  })

  it('vínculo de outra barbearia pela rota desta: 404', async () => {
    const app = await makeApp()
    const { manager, shopId } = await setUp(app)

    const response = await call(app, manager, 'GET', `/barbershops/${shopId}/memberships/11111111-1111-4111-8111-111111111111/commission-rules`)

    expect(response.statusCode).toBe(404)
  })

  it('o barbeiro vê as próprias regras; o gerente e os demais recebem 404 nessa rota', async () => {
    const app = await makeApp()
    const { manager, barber, membershipId, rulesUrl } = await setUp(app)
    await call(app, manager, 'POST', rulesUrl, percent40)
    const stranger = await signUp(app, 'estranho@exemplo.com')

    const own = await call(app, barber, 'GET', `/memberships/${membershipId}/commission-rules`)
    expect(own.statusCode).toBe(200)
    expect(commissionRuleListResponseSchema.parse(own.json()).rules).toHaveLength(1)

    for (const token of [manager, stranger]) {
      expect((await call(app, token, 'GET', `/memberships/${membershipId}/commission-rules`)).statusCode).toBe(404)
    }
  })

  it('sem sessão: 401', async () => {
    const app = await makeApp()
    expect((await call(app, 'inventado', 'GET', '/memberships/11111111-1111-4111-8111-111111111111/commission-rules')).statusCode).toBe(401)
  })
})
