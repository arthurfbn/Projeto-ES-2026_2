import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { BarberDashboardResponse, ManagerDashboardResponse, MeResponse } from '@shavey/contracts'
import { renderRoute, settle, waitUntil } from '@/test/render'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const navalha = { id: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11', name: 'Navalha' }
const capital = { id: '1c7a7b63-7b9f-4a8f-8e54-3b4d2c1e0f22', name: 'Capital' }

const leo: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Léo', email: 'leo@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [
    { id: '3e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b', barbershopId: navalha.id, barbershopName: navalha.name, kind: 'fixed' },
    { id: '4f0a1b2c-3d4e-4f5a-8b6c-7d8e9f0a1b2c', barbershopId: capital.id, barbershopName: capital.name, kind: 'fixed' },
  ],
}
const client: MeResponse = { ...leo, memberships: [] }

/** CA14: 3 Cortes de R$ 50 a 40% e gorjeta de R$ 5 em um; duas avaliações (5 e 4). */
const ca14: BarberDashboardResponse = {
  from: '2026-11-01',
  to: '2026-11-30',
  barbershopId: null,
  totals: {
    revenueCents: 15000,
    commissionCents: 6000,
    tipCents: 500,
    completedCount: 3,
    marginBp: 4000,
    averageTicketCents: 5000,
    averageRating: 4.5,
    reviewCount: 2,
  },
  topServices: [
    { service: { id: '2d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a', name: 'Corte' }, barbershop: navalha, averageRating: 4.5, reviewCount: 2 },
  ],
}

const empty: BarberDashboardResponse = {
  ...ca14,
  totals: {
    revenueCents: 0,
    commissionCents: 0,
    tipCents: 0,
    completedCount: 0,
    marginBp: null,
    averageTicketCents: null,
    averageRating: null,
    reviewCount: 0,
  },
  topServices: [],
}

/** CA15: a Navalha com Léo (2 Cortes de R$ 50 a 40%) e Bia (Barba de R$ 30, sem regra). */
const ca15: ManagerDashboardResponse = {
  from: '2026-11-01',
  to: '2026-11-30',
  barbershopId: null,
  barbershops: [navalha],
  totals: {
    revenueCents: 13000,
    commissionCents: 4000,
    resultCents: 9000,
    marginBp: 6923,
    completedCount: 3,
    cancelledCount: 1,
    noShowCount: 1,
  },
  barbers: [
    { membershipId: '3e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b', name: 'Léo', barbershop: navalha, revenueCents: 10000, commissionCents: 4000, completedCount: 2 },
    { membershipId: '5b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d04', name: 'Bia', barbershop: navalha, revenueCents: 3000, commissionCents: 0, completedCount: 1 },
  ],
}

/** Gerente da Navalha que não atende. */
const manager: MeResponse = { ...leo, managedBarbershops: [navalha, capital], memberships: [] }
/** Gerente que também atende. */
const both: MeResponse = { ...leo, managedBarbershops: [navalha] }

function api(me: MeResponse, response: BarberDashboardResponse = ca14) {
  const requested: string[] = []
  server.use(
    http.get('*/api/me', () => HttpResponse.json(me)),
    http.get('*/api/invitations', () => HttpResponse.json({ invitations: [] })),
    http.get('*/api/platform-services', () => HttpResponse.json({ services: [] })),
    http.get('*/api/me/recent-barbershops', () => HttpResponse.json({ barbershops: [] })),
    http.get('*/api/me/dashboard', ({ request }) => {
      requested.push(new URL(request.url).search)
      return HttpResponse.json(response)
    }),
    http.get('*/api/me/manager-dashboard', ({ request }) => {
      requested.push(`gerente${new URL(request.url).search}`)
      return HttpResponse.json(ca15)
    }),
  )
  return requested
}

const panel = (wrapper: Awaited<ReturnType<typeof renderRoute>>['wrapper']) => wrapper.get('[data-testid="barber-dashboard"]').text()

describe('painel do barbeiro (R20)', () => {
  it('CA14: faturamento, comissão, gorjetas, margem, ticket médio e avaliações', async () => {
    api(leo)
    const { wrapper } = await renderRoute('/painel')
    await waitUntil(() => wrapper.find('[data-testid="barber-dashboard"]').exists())

    const text = panel(wrapper)
    expect(text).toMatch(/Faturamento\s*R\$\s150,00/)
    expect(text).toMatch(/Comissão\s*R\$\s60,00/)
    expect(text).toMatch(/Gorjetas\s*R\$\s5,00/)
    expect(text).toMatch(/Margem\s*40%/)
    expect(text).toMatch(/Ticket médio\s*R\$\s50,00/)
    expect(text).toMatch(/Atendimentos\s*3/)
    expect(text).toContain('4,5 de 5')
    expect(text).toContain('Corte')
  })

  it('filtra por barbearia e por período', async () => {
    const requested = api(leo)
    const { wrapper } = await renderRoute('/painel')
    await waitUntil(() => wrapper.find('[data-testid="barber-dashboard"]').exists())

    await wrapper.get('select').setValue(capital.id)
    await waitUntil(() => requested.some((search) => search.includes(`barbershopId=${capital.id}`)))
    await wrapper.get('input[type="date"]').setValue('2026-10-01')
    await waitUntil(() => requested.some((search) => search.includes('from=2026-10-01')))

    expect(requested.at(-1)).toContain(`barbershopId=${capital.id}`)
  })

  it('período sem atendimento: zeros e "—" onde não dá para calcular', async () => {
    api(leo, empty)
    const { wrapper } = await renderRoute('/painel')
    await waitUntil(() => wrapper.find('[data-testid="barber-dashboard"]').exists())
    await settle()

    const text = panel(wrapper)
    expect(text).toMatch(/Margem\s*—/)
    expect(text).toMatch(/Ticket médio\s*—/)
    expect(text).toContain('Nenhuma avaliação no período.')
  })

  it('"Painel" aparece na navbar só para quem atende em alguma barbearia', async () => {
    api(leo)
    const asBarber = await renderRoute('/')
    await waitUntil(() => asBarber.wrapper.find('nav[aria-label="Principal"]').exists())
    expect(asBarber.wrapper.get('nav[aria-label="Principal"]').text()).toContain('Painel')
    asBarber.wrapper.unmount()
    document.body.innerHTML = ''

    server.resetHandlers()
    api(client)
    const asClient = await renderRoute('/')
    await waitUntil(() => asClient.wrapper.find('nav[aria-label="Principal"]').exists())
    expect(asClient.wrapper.get('nav[aria-label="Principal"]').text()).not.toContain('Painel')
  })
})

describe('painel do gerente (R21)', () => {
  it('CA15: faturamento, comissões, resultado, margem, cancelamentos, não comparecimentos e a equipe', async () => {
    api(manager)
    const { wrapper } = await renderRoute('/painel')
    await waitUntil(() => wrapper.find('[data-testid="manager-dashboard"]').exists())

    const text = wrapper.get('[data-testid="manager-dashboard"]').text()
    expect(text).toMatch(/Faturamento\s*R\$\s130,00/)
    expect(text).toMatch(/Comissões\s*R\$\s40,00/)
    expect(text).toMatch(/Resultado\s*R\$\s90,00/)
    expect(text).toMatch(/Margem\s*69,23%/)
    expect(text).toMatch(/Cancelamentos\s*1/)
    expect(text).toMatch(/Não compareceu\s*1/)
    expect(text).toContain('Léo')
    expect(text).toContain('Bia')
  })

  it('filtra por barbearia (geral = todas)', async () => {
    const requested = api(manager)
    const { wrapper } = await renderRoute('/painel')
    await waitUntil(() => wrapper.find('[data-testid="manager-dashboard"]').exists())

    await wrapper.get('select').setValue(capital.id)
    await waitUntil(() => requested.some((search) => search.includes(`barbershopId=${capital.id}`)))

    expect(requested.at(-1)).toMatch(/^gerente/)
  })

  it('quem atende e gerencia escolhe "Como barbeiro" ou "Como gerente"', async () => {
    const requested = api(both)
    const { wrapper } = await renderRoute('/painel')
    await waitUntil(() => wrapper.find('[data-testid="barber-dashboard"]').exists())

    const asManager = wrapper.findAll('button').find((candidate) => candidate.text() === 'Como gerente')
    await asManager?.trigger('click')
    await waitUntil(() => wrapper.find('[data-testid="manager-dashboard"]').exists())

    expect(requested.some((search) => search.startsWith('gerente'))).toBe(true)
  })

  it('"Painel" aparece na navbar para quem só gerencia', async () => {
    api(manager)
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('nav[aria-label="Principal"]').exists())

    expect(wrapper.get('nav[aria-label="Principal"]').text()).toContain('Painel')
  })
})
