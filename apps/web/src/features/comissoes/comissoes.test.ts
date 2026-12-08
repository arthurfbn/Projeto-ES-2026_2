import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type {
  BarbershopResponse,
  CommissionActivation,
  CommissionEntryListResponse,
  CommissionRule,
  MeResponse,
  Membership,
  OwnMembershipResponse,
} from '@shavey/contracts'
import { todaySaoPaulo } from '@/lib/dates'
import { renderRoute, settle, waitUntil } from '@/test/render'
import { describeWeekdays } from './format'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const shopId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11'
const corteId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e41'
const leoId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e31'
const biaId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e32'
const leoUserId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e51'
const biaUserId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e52'
const rulesUrl = `*/api/barbershops/${shopId}/commission-rules`

const ze: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé Navalha', email: 'ze@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [],
}
const address = {
  cep: '01310100',
  street: 'Avenida Paulista',
  number: '1578',
  complement: null,
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
}
const shop: BarbershopResponse = {
  barbershop: { id: shopId, name: 'Navalha', ...address },
  roles: { manager: true, barber: false },
}

const membership = (id: string, userId: string, name: string): Membership => ({
  id,
  barber: { id: userId, name },
  kind: 'fixed',
  hiredAt: '2026-11-21T13:00:00.000Z',
  isExclusive: false,
  acceptsAppointments: true,
  isActive: true,
  shift: [],
})

const padrao: CommissionRule = {
  id: '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  name: 'Padrão 40%',
  service: null,
  terms: { kind: 'percentage', percentageBp: 4000 },
  durationDays: null,
  weekdays: [],
}
const fimDeAno: CommissionRule = {
  id: '8b2c3d4e-5f6a-4b7c-8d8e-0f1a2b3c4d5e',
  name: 'Fim de ano 50%',
  service: null,
  terms: { kind: 'percentage', percentageBp: 5000 },
  durationDays: 31,
  weekdays: [],
}
const terca: CommissionRule = {
  id: '0d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6b',
  name: 'Terça 50%',
  service: null,
  terms: { kind: 'percentage', percentageBp: 5000 },
  durationDays: null,
  weekdays: [2],
}
const doCorte: CommissionRule = {
  id: '9c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
  name: 'Corte fixo',
  service: { id: corteId, name: 'Corte' },
  terms: { kind: 'fixed', fixedCents: 1500 },
  durationDays: null,
  weekdays: [],
}
const activationIds = {
  fimDeAno: '1d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f60',
  padrao: '2e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a71',
  leo: '3f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b82',
  bia: '4a7b8c9d-0e1f-4a2b-9c3d-4e5f6a7b8c93',
  nova: '5b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d04',
}

const activation = (rule: CommissionRule, overrides: Partial<CommissionActivation> = {}): CommissionActivation => ({
  id: activationIds.padrao,
  rule,
  startsOn: '2026-12-01',
  endsOn: rule.durationDays ? '2026-12-31' : null,
  status: 'active',
  effective: true, acceptance: 'automatic',
  ...overrides,
})

const thisMonth = todaySaoPaulo().slice(0, 7)

/** Corte com a Padrão 40% e gorjeta de R$ 5; Barba "sem regra". */
const monthEntries = (month = thisMonth): CommissionEntryListResponse => ({
  month,
  entries: [
    {
      id: '6c9d0e1f-2a3b-4c4d-9e5f-6a7b8c9d0e15',
      appointmentId: '7d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f26',
      attendedOn: `${month}-01`,
      service: { id: corteId, name: 'Corte' },
      baseCents: 5000,
      commissionCents: 2000,
      tipCents: 500,
      rule: padrao,
    },
    {
      id: '8e1f2a3b-4c5d-4e6f-9a7b-8c9d0e1f2a37',
      appointmentId: '9f2a3b4c-5d6e-4f7a-8b8c-9d0e1f2a3b48',
      attendedOn: `${month}-01`,
      service: { id: corteId, name: 'Barba' },
      baseCents: 3000,
      commissionCents: 0,
      tipCents: 0,
      rule: null,
    },
  ],
  totals: { baseCents: 8000, commissionCents: 2000, tipCents: 500 },
})

/** Gestão da Navalha com Léo e Bia na Equipe; API de comissões com estado. */
function managerApi(
  options: { rules?: CommissionRule[]; activations?: CommissionActivation[]; failActivation?: () => Response } = {},
) {
  let rules = [...(options.rules ?? [])]
  let activations = [...(options.activations ?? [])]
  const calls: Array<{ action: string; body?: unknown }> = []
  server.use(
    http.get('*/api/me', () => HttpResponse.json(ze)),
    http.get(`*/api/barbershops/${shopId}`, () => HttpResponse.json(shop)),
    http.get(`*/api/barbershops/${shopId}/services`, () =>
      HttpResponse.json({ services: [{ id: corteId, name: 'Corte', priceCents: 4500, durationMinutes: 30, isActive: true }] }),
    ),
    http.get(`*/api/barbershops/${shopId}/memberships`, () =>
      HttpResponse.json({
        memberships: [membership(leoId, leoUserId, 'Léo Tesoura'), membership(biaId, biaUserId, 'Bia Navalha')],
      }),
    ),
    http.get(`*/api/barbershops/${shopId}/invitations`, () => HttpResponse.json({ invitations: [] })),
    http.get(`*/api/barbershops/${shopId}/appointments`, () =>
      HttpResponse.json({ date: todaySaoPaulo(), appointments: [] }),
    ),
    http.get(rulesUrl, () => HttpResponse.json({ rules })),
    http.post(rulesUrl, async ({ request }) => {
      const body = (await request.json()) as { name: string }
      calls.push({ action: 'create', body })
      const created: CommissionRule = { ...padrao, id: activationIds.nova, name: body.name }
      rules = [created, ...rules]
      return HttpResponse.json({ rule: created }, { status: 201 })
    }),
    http.post(`${rulesUrl}/:ruleId/activations`, async ({ request, params }) => {
      const body = (await request.json()) as { membershipIds: string[]; startsOn: string }
      calls.push({ action: 'activate', body: { ruleId: params.ruleId, ...body } })
      if (options.failActivation) return options.failActivation()
      const rule = rules.find((candidate) => candidate.id === params.ruleId) ?? padrao
      const created = body.membershipIds.map((id) => ({
        ...activation(rule, {
          id: id === leoId ? activationIds.leo : activationIds.bia,
          startsOn: body.startsOn,
        }),
        barber: { name: id === leoId ? 'Léo Tesoura' : 'Bia Navalha' },
      }))
      activations = [...activations, ...created]
      return HttpResponse.json({ activations: created }, { status: 201 })
    }),
    http.get(`*/api/barbershops/${shopId}/memberships/:membershipId/commission-activations`, () =>
      HttpResponse.json({ activations }),
    ),
    http.get(`*/api/barbershops/${shopId}/memberships/:membershipId/commission-entries`, ({ request }) =>
      HttpResponse.json(monthEntries(new URL(request.url).searchParams.get('month') ?? thisMonth)),
    ),
    http.post(`*/api/barbershops/${shopId}/commission-activations/:activationId/end`, async ({ request, params }) => {
      const body = (await request.json()) as { endsOn: string }
      calls.push({ action: 'end', body })
      activations = activations.map((current) =>
        current.id === params.activationId ? { ...current, endsOn: body.endsOn } : current,
      )
      return HttpResponse.json({ activation: activations.find((current) => current.id === params.activationId) })
    }),
  )
  return calls
}

type Wrapper = Awaited<ReturnType<typeof renderRoute>>['wrapper']

const button = (wrapper: Wrapper, text: string) => {
  const found = wrapper.findAll('button').find((candidate) => candidate.text() === text)
  if (!found) throw new Error(`botão ${text} não encontrado`)
  return found
}

function input(wrapper: Wrapper, label: string) {
  const field = wrapper.findAll('label').find((candidate) => candidate.text() === label)
  if (!field) throw new Error(`campo ${label} não encontrado`)
  return wrapper.get<HTMLInputElement>(`#${field.attributes('for')}`)
}

const openShop = async () => {
  const { wrapper } = await renderRoute(`/barbearias/${shopId}`)
  await waitUntil(() => wrapper.text().includes('Comissões'))
  return wrapper
}

describe('catálogo de comissões (R18; ADR-0025)', () => {
  it('lista as regras com termos, escopo e duração', async () => {
    managerApi({ rules: [padrao, fimDeAno, doCorte] })
    const wrapper = await openShop()
    await waitUntil(() => wrapper.find('[data-testid="commission-catalog"]').exists())

    const catalog = wrapper.get('[data-testid="commission-catalog"]').text()
    expect(catalog).toContain('Padrão 40%')
    expect(catalog).toContain('40% do preço')
    expect(catalog).toContain('Todos os serviços · Sem fim')
    expect(catalog).toContain('Fim de ano 50%')
    expect(catalog).toContain('31 dias')
    expect(catalog).toMatch(/R\$\s15,00 por atendimento/)
    expect(catalog).toContain('Corte')
  })

  it('#82: mostra os dias da semana da regra; sem dias, vale todos os dias', async () => {
    managerApi({ rules: [padrao, terca] })
    const wrapper = await openShop()
    await waitUntil(() => wrapper.find('[data-testid="commission-catalog"]').exists())

    const catalog = wrapper.get('[data-testid="commission-catalog"]').text()
    expect(catalog).toContain('Todos os serviços · Sem fim · Todos os dias')
    expect(catalog).toContain('Todos os serviços · Sem fim · Só terça')
  })

  it('#82: cria regra só para terça e sábado', async () => {
    const calls = managerApi()
    const wrapper = await openShop()

    await input(wrapper, 'Nome da regra').setValue('Dias fracos 50%')
    await input(wrapper, 'Percentual (%)').setValue('50')
    await input(wrapper, 'Sábado').setValue(true)
    await input(wrapper, 'Terça').setValue(true)
    await wrapper.get('form[aria-label="Nova regra de comissão"]').trigger('submit')
    await waitUntil(() => wrapper.text().includes('criada'))

    expect(calls).toEqual([
      {
        action: 'create',
        body: {
          name: 'Dias fracos 50%',
          kind: 'percentage',
          percentageBp: 5000,
          serviceId: null,
          durationDays: null,
          weekdays: [2, 6],
        },
      },
    ])
  })

  it('cria regra percentual com duas casas e duração em dias', async () => {
    const calls = managerApi()
    const wrapper = await openShop()

    await input(wrapper, 'Nome da regra').setValue('Fim de ano 50%')
    await input(wrapper, 'Percentual (%)').setValue('42,5')
    await input(wrapper, 'Dura um período').setValue(true)
    await settle()
    await input(wrapper, 'Duração (dias)').setValue('31')
    await wrapper.get('form[aria-label="Nova regra de comissão"]').trigger('submit')
    await waitUntil(() => wrapper.text().includes('criada'))

    expect(calls).toEqual([
      {
        action: 'create',
        body: {
          name: 'Fim de ano 50%',
          kind: 'percentage',
          percentageBp: 4250,
          serviceId: null,
          durationDays: 31,
          weekdays: [],
        },
      },
    ])
  })

  it('percentual acima de 100 dá erro no campo, sem chamar a API', async () => {
    const calls = managerApi()
    const wrapper = await openShop()

    await input(wrapper, 'Nome da regra').setValue('Errada')
    await input(wrapper, 'Percentual (%)').setValue('101')
    await wrapper.get('form[aria-label="Nova regra de comissão"]').trigger('submit')
    await settle()

    expect(wrapper.text()).toContain('Informe um percentual de 0 a 100, com até duas casas.')
    expect(calls).toEqual([])
  })

  it('CA13b: ativa a mesma regra para Léo e Bia de uma vez', async () => {
    const calls = managerApi({ rules: [padrao] })
    const wrapper = await openShop()
    await waitUntil(() => wrapper.find('button[aria-label="Ativar Padrão 40%"]').exists())

    await wrapper.get('button[aria-label="Ativar Padrão 40%"]').trigger('click')
    await waitUntil(() => wrapper.find(`input[type="checkbox"][value="${leoId}"]`).exists())
    for (const id of [leoId, biaId]) {
      await wrapper.get(`input[type="checkbox"][value="${id}"]`).setValue(true)
    }
    await settle()
    await button(wrapper, 'Ativar para 2').trigger('click')
    await waitUntil(() => wrapper.text().includes('ativada para'))

    expect(calls).toEqual([
      { action: 'activate', body: { ruleId: padrao.id, membershipIds: [leoId, biaId], startsOn: todaySaoPaulo() } },
    ])
    expect(wrapper.get('[role="status"]').text()).toBe('"Padrão 40%" ativada para Léo Tesoura, Bia Navalha.')
  })

  it('início no passado mostra o motivo e nada é ativado', async () => {
    const message = 'A ativação começa hoje ou depois: o que já foi lançado não é recalculado.'
    managerApi({
      rules: [padrao],
      failActivation: () =>
        HttpResponse.json({ error: 'START_IN_PAST', message, fields: { startsOn: message } }, { status: 400 }),
    })
    const wrapper = await openShop()
    await waitUntil(() => wrapper.find('button[aria-label="Ativar Padrão 40%"]').exists())

    await wrapper.get('button[aria-label="Ativar Padrão 40%"]').trigger('click')
    await waitUntil(() => wrapper.find(`input[type="checkbox"][value="${leoId}"]`).exists())
    await wrapper.get(`input[type="checkbox"][value="${leoId}"]`).setValue(true)
    await settle()
    await button(wrapper, 'Ativar para 1').trigger('click')

    await waitUntil(() => wrapper.text().includes(message))
  })
})

describe('comissão do barbeiro na Equipe (R18a)', () => {
  it('mostra as ativações, marca a que vale hoje e encerra antes do previsto', async () => {
    const calls = managerApi({
      rules: [padrao, fimDeAno],
      activations: [
        activation(fimDeAno, { id: activationIds.fimDeAno, effective: true, acceptance: 'automatic' }),
        activation(padrao, { id: activationIds.padrao, effective: false, acceptance: 'automatic' }),
      ],
    })
    const wrapper = await openShop()
    await waitUntil(() => wrapper.findAll('button').some((candidate) => candidate.text() === 'Comissão'))

    await button(wrapper, 'Comissão').trigger('click')
    await waitUntil(() => wrapper.find('[data-testid="commission-activations"]').exists())
    const list = wrapper.get('[data-testid="commission-activations"]').text()
    expect(list).toContain('Fim de ano 50%')
    expect(list).toContain('Vale hoje')
    expect(list).toContain('01/12/2026 a 31/12/2026')
    expect(list).toContain('Desde 01/12/2026')

    await wrapper.get('button[aria-label="Encerrar Fim de ano 50% de Léo Tesoura"]').trigger('click')
    await settle()
    await button(wrapper, 'Confirmar').trigger('click')
    await waitUntil(() => calls.some((call) => call.action === 'end'))

    expect(calls.at(-1)).toEqual({ action: 'end', body: { endsOn: todaySaoPaulo() } })
  })

  it('CA17: o gerente vê os lançamentos do mês do barbeiro e os totais', async () => {
    managerApi({ rules: [padrao], activations: [activation(padrao)] })
    const wrapper = await openShop()
    await waitUntil(() => wrapper.findAll('button').some((candidate) => candidate.text() === 'Comissão'))

    await button(wrapper, 'Comissão').trigger('click')
    await waitUntil(() => wrapper.find('[data-testid="commission-entries"]').exists())

    const entries = wrapper.get('[data-testid="commission-entries"]').text()
    expect(entries).toContain('Corte')
    expect(entries).toContain('Sem regra')
    expect(entries).toMatch(/Comissão do mês\s*R\$\s20,00/)
    expect(entries).toMatch(/Gorjetas\s*R\$\s5,00/)
  })

  it('barbeiro sem comissão ativada vê o aviso de "sem regra"', async () => {
    managerApi({ rules: [padrao] })
    const wrapper = await openShop()
    await waitUntil(() => wrapper.findAll('button').some((candidate) => candidate.text() === 'Comissão'))

    await button(wrapper, 'Comissão').trigger('click')
    await waitUntil(() => wrapper.text().includes('Sem comissão ativada'))

    expect(wrapper.get('[data-testid="barber-commission"]').text()).toContain('"sem regra"')
  })
})

describe('barbeiro vê a própria comissão na página do vínculo', () => {
  function ownApi() {
    const months: string[] = []
    const own: OwnMembershipResponse = {
      membership: {
        id: leoId,
        barbershop: { id: shopId, name: 'Navalha', ...address },
        hiredAt: '2026-11-21T13:00:00.000Z',
        approvedBy: { name: 'Zé Navalha' },
        isExclusive: false,
        acceptsAppointments: true,
        isActive: true,
        shift: [],
      },
    }
    server.use(
      http.get('*/api/me', () => HttpResponse.json(ze)),
      http.get(`*/api/memberships/${leoId}`, () => HttpResponse.json(own)),
      http.get(`*/api/memberships/${leoId}/availability`, () => HttpResponse.json({ availability: [] })),
      http.get(`*/api/memberships/${leoId}/commission-activations`, () =>
        HttpResponse.json({ activations: [activation(padrao)] }),
      ),
      http.get(`*/api/memberships/${leoId}/commission-entries`, ({ request }) => {
        const month = new URL(request.url).searchParams.get('month') ?? thisMonth
        months.push(month)
        return HttpResponse.json(month === thisMonth ? monthEntries() : { ...monthEntries(month), entries: [], totals: { baseCents: 0, commissionCents: 0, tipCents: 0 } })
      }),
    )
    return months
  }

  it('CA17: lançamentos do mês com data, serviço, base, regra, comissão e gorjeta, e os totais', async () => {
    ownApi()
    const { wrapper } = await renderRoute(`/vinculos/${leoId}`)
    await waitUntil(() => wrapper.find('[data-testid="commission-entries"]').exists())

    const entries = wrapper.get('[data-testid="commission-entries"]').text()
    expect(entries).toContain(`01/${thisMonth.slice(5)}`)
    expect(entries).toContain('Corte')
    expect(entries).toContain('Padrão 40%')
    expect(entries).toMatch(/R\$\s50,00/)
    expect(entries).toContain('Sem regra')
    expect(entries).toMatch(/Comissão do mês\s*R\$\s20,00/)
    expect(entries).toMatch(/Gorjetas\s*R\$\s5,00/)
  })

  it('trocar o mês busca os lançamentos daquele mês; mês sem atendimento avisa', async () => {
    const months = ownApi()
    const { wrapper } = await renderRoute(`/vinculos/${leoId}`)
    await waitUntil(() => wrapper.find('[data-testid="commission-entries"]').exists())

    await input(wrapper, 'Mês').setValue('2026-01')
    await waitUntil(() => wrapper.text().includes('Nenhum atendimento concluído neste mês.'))

    expect(months).toContain('2026-01')
  })

  it('lista as ativações, só leitura', async () => {
    ownApi()
    const { wrapper } = await renderRoute(`/vinculos/${leoId}`)
    await waitUntil(() => wrapper.find('[data-testid="commission-activations"]').exists())

    const section = wrapper.get('section[aria-labelledby="commission-title"]')
    expect(section.text()).toContain('Padrão 40%')
    expect(section.text()).toContain('Vale hoje')
    expect(section.findAll('button')).toHaveLength(0)
  })
})

describe('describeWeekdays (#82)', () => {
  it('a semana começa na segunda e o domingo fica por último', () => {
    expect(describeWeekdays({ weekdays: [] })).toBe('Todos os dias')
    expect(describeWeekdays({ weekdays: [0] })).toBe('Só domingo')
    expect(describeWeekdays({ weekdays: [0, 6] })).toBe('Sábado e domingo')
    expect(describeWeekdays({ weekdays: [1, 3, 5] })).toBe('Segunda, quarta e sexta')
  })
})
