import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { BarbershopResponse, CommissionRule, MeResponse, Membership, OwnMembershipResponse } from '@shavey/contracts'
import { todaySaoPaulo } from '@/lib/dates'
import { renderRoute, settle, waitUntil } from '@/test/render'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const ze: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé Navalha', email: 'ze@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [],
}
const shopId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11'
const membershipId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e31'
const corteId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e41'
const rulesUrl = `*/api/barbershops/${shopId}/memberships/${membershipId}/commission-rules`

const address = {
  cep: '01310100',
  street: 'Avenida Paulista',
  number: '1578',
  complement: null,
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
}
const shop: BarbershopResponse = { barbershop: { id: shopId, name: 'Navalha', ...address }, roles: { manager: true, barber: false } }
const leo: Membership = {
  id: membershipId,
  barber: { id: '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', name: 'Léo Tesoura' },
  hiredAt: '2026-11-21T13:00:00.000Z',
  isExclusive: false,
  acceptsAppointments: true,
  isActive: true,
  shift: [],
}

const generalRule: CommissionRule = {
  id: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e51',
  service: null,
  terms: { kind: 'percentage', percentageBp: 4000 },
  validFrom: '2026-12-01',
  validUntil: null,
  status: 'active',
}
const scheduledRule: CommissionRule = {
  id: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e52',
  service: { id: corteId, name: 'Corte' },
  terms: { kind: 'fixed', fixedCents: 1500 },
  validFrom: '2027-01-01',
  validUntil: null,
  status: 'scheduled',
}

/** Gestão da Navalha com o Léo na Equipe; API de regras com estado. */
function managerApi(initial: CommissionRule[] = [], respond?: () => Response) {
  let rules = [...initial]
  const calls: Array<{ action: string; body?: unknown }> = []
  server.use(
    http.get('*/api/me', () => HttpResponse.json(ze)),
    http.get(`*/api/barbershops/${shopId}`, () => HttpResponse.json(shop)),
    http.get(`*/api/barbershops/${shopId}/services`, () =>
      HttpResponse.json({ services: [{ id: corteId, name: 'Corte', priceCents: 4500, durationMinutes: 30, isActive: true }] }),
    ),
    http.get(`*/api/barbershops/${shopId}/memberships`, () => HttpResponse.json({ memberships: [leo] })),
    http.get(`*/api/barbershops/${shopId}/invitations`, () => HttpResponse.json({ invitations: [] })),
    http.get(`*/api/barbershops/${shopId}/appointments`, () => HttpResponse.json({ date: todaySaoPaulo(), appointments: [] })),
    http.get(rulesUrl, () => HttpResponse.json({ rules })),
    http.post(rulesUrl, async ({ request }) => {
      const body = await request.json()
      calls.push({ action: 'create', body })
      if (respond) return respond()
      const created: CommissionRule = { ...generalRule, id: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e59', terms: { kind: 'percentage', percentageBp: 4250 } }
      rules = [created, ...rules]
      return HttpResponse.json({ rule: created }, { status: 201 })
    }),
    http.post(`${rulesUrl}/:ruleId/end`, async ({ request, params }) => {
      const body = (await request.json()) as { validUntil: string }
      calls.push({ action: 'end', body })
      rules = rules.map((rule) => (rule.id === params.ruleId ? { ...rule, validUntil: body.validUntil } : rule))
      return HttpResponse.json({ rule: rules.find((rule) => rule.id === params.ruleId) })
    }),
    http.delete(`${rulesUrl}/:ruleId`, ({ params }) => {
      calls.push({ action: 'delete' })
      rules = rules.filter((rule) => rule.id !== params.ruleId)
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return calls
}

type Wrapper = Awaited<ReturnType<typeof renderRoute>>['wrapper']

const button = (wrapper: Wrapper, text: string) => {
  const found = wrapper.findAll('button').find((b) => b.text() === text)
  if (!found) throw new Error(`botão ${text} não encontrado`)
  return found
}

function input(wrapper: Wrapper, label: string) {
  const field = wrapper.findAll('label').find((l) => l.text() === label)
  if (!field) throw new Error(`campo ${label} não encontrado`)
  return wrapper.get<HTMLInputElement>(`#${field.attributes('for')}`)
}

async function openPanel(wrapper: Wrapper) {
  await waitUntil(() => wrapper.findAll('button').some((b) => b.text() === 'Comissão'))
  await button(wrapper, 'Comissão').trigger('click')
  await waitUntil(() => wrapper.find('[data-testid="commission-panel"]').exists())
}

describe('gerente define a comissão do barbeiro (R18)', () => {
  it('lista as regras com escopo, termos, vigência e situação', async () => {
    managerApi([scheduledRule, generalRule])
    const { wrapper } = await renderRoute(`/barbearias/${shopId}`)
    await openPanel(wrapper)
    await waitUntil(() => wrapper.find('[data-testid="commission-rules"]').exists())

    const list = wrapper.get('[data-testid="commission-rules"]').text()
    expect(list).toContain('Geral (todos os serviços)')
    expect(list).toContain('40% do preço')
    expect(list).toContain('Desde 01/12/2026')
    expect(list).toContain('Vigente')
    expect(list).toMatch(/R\$\s15,00 por atendimento/)
    expect(list).toContain('Agendada')
  })

  it('cria regra percentual com duas casas: envia pontos-base e começa hoje', async () => {
    const calls = managerApi()
    const { wrapper } = await renderRoute(`/barbearias/${shopId}`)
    await openPanel(wrapper)

    await input(wrapper, 'Percentual (%)').setValue('42,5')
    await wrapper.get('form[aria-label="Nova regra de comissão"]').trigger('submit')
    await waitUntil(() => wrapper.text().includes('Regra criada.'))

    expect(calls).toEqual([
      { action: 'create', body: { kind: 'percentage', percentageBp: 4250, serviceId: null, validFrom: todaySaoPaulo(), validUntil: null } },
    ])
    await waitUntil(() => wrapper.get('[data-testid="commission-rules"]').text().includes('42,5% do preço'))
  })

  it('escalonada envia as faixas com a última sem limite', async () => {
    const calls = managerApi()
    const { wrapper } = await renderRoute(`/barbearias/${shopId}`)
    await openPanel(wrapper)

    await wrapper.findAll('input[name="commission-kind"]').find((radio) => radio.attributes('value') === 'tiered')?.setValue(true)
    await settle()
    await input(wrapper, 'Faixa 1: até (R$)').setValue('3.000,00')
    await input(wrapper, 'Faixa 1: %').setValue('40')
    await input(wrapper, 'Faixa 2: %').setValue('50')
    await wrapper.get('form[aria-label="Nova regra de comissão"]').trigger('submit')
    await waitUntil(() => calls.length === 1)

    expect(calls[0]?.body).toMatchObject({
      kind: 'tiered',
      tiers: [
        { upToCents: 300000, percentageBp: 4000 },
        { upToCents: null, percentageBp: 5000 },
      ],
    })
  })

  it('percentual acima de 100 dá erro no campo, sem chamar a API', async () => {
    const calls = managerApi()
    const { wrapper } = await renderRoute(`/barbearias/${shopId}`)
    await openPanel(wrapper)

    await input(wrapper, 'Percentual (%)').setValue('101')
    await wrapper.get('form[aria-label="Nova regra de comissão"]').trigger('submit')
    await settle()

    expect(wrapper.text()).toContain('Informe um percentual de 0 a 100, com até duas casas.')
    expect(calls).toEqual([])
  })

  it('CA13: vigência que se cruza com outra regra mostra o motivo', async () => {
    const message = 'Já existe uma regra deste escopo com vigência que se cruza. Encerre a outra antes.'
    managerApi([generalRule], () => HttpResponse.json({ error: 'OVERLAPPING_RULE', message }, { status: 409 }))
    const { wrapper } = await renderRoute(`/barbearias/${shopId}`)
    await openPanel(wrapper)

    await input(wrapper, 'Percentual (%)').setValue('50')
    await wrapper.get('form[aria-label="Nova regra de comissão"]').trigger('submit')

    await waitUntil(() => wrapper.text().includes(message))
  })

  it('encerrar envia o fim (hoje por padrão); só a regra agendada pode ser excluída', async () => {
    const calls = managerApi([scheduledRule, generalRule])
    const { wrapper } = await renderRoute(`/barbearias/${shopId}`)
    await openPanel(wrapper)
    await waitUntil(() => wrapper.find('[data-testid="commission-rules"]').exists())

    expect(wrapper.find('button[aria-label="Excluir regra geral"]').exists()).toBe(false)
    await wrapper.get('button[aria-label="Encerrar regra geral"]').trigger('click')
    await button(wrapper, 'Confirmar').trigger('click')
    await waitUntil(() => calls.length === 1)
    expect(calls[0]).toEqual({ action: 'end', body: { validUntil: todaySaoPaulo() } })

    await wrapper.get('button[aria-label="Excluir regra Corte"]').trigger('click')
    await waitUntil(() => !wrapper.get('[data-testid="commission-rules"]').text().includes('Corte'))
  })
})

describe('barbeiro vê a própria comissão na página do vínculo', () => {
  it('lista as regras só para leitura', async () => {
    const own: OwnMembershipResponse = {
      membership: {
        id: membershipId,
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
      http.get(`*/api/memberships/${membershipId}`, () => HttpResponse.json(own)),
      http.get(`*/api/memberships/${membershipId}/availability`, () => HttpResponse.json({ availability: [] })),
      http.get(`*/api/memberships/${membershipId}/commission-rules`, () => HttpResponse.json({ rules: [generalRule] })),
    )
    const { wrapper } = await renderRoute(`/vinculos/${membershipId}`)
    await waitUntil(() => wrapper.find('[data-testid="commission-rules"]').exists())

    const section = wrapper.get('section[aria-labelledby="commission-title"]')
    expect(section.text()).toContain('40% do preço')
    expect(section.findAll('button')).toHaveLength(0)
  })
})
