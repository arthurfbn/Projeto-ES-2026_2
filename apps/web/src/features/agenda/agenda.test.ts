import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type {
  BarbershopResponse,
  BarbershopScheduleResponse,
  MeResponse,
  MyAppointment,
  RecentBarbershopsResponse,
  ScheduleAppointment,
} from '@shavey/contracts'
import { renderRoute, waitUntil } from '@/test/render'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const navalha = { id: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11', name: 'Navalha' }
const capital = { id: '1c7a7b63-7b9f-4a8f-8e54-3b4d2c1e0f22', name: 'Capital' }

const ze: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé', email: 'ze@exemplo.com', phone: '11987654321' },
  managedBarbershops: [navalha],
  memberships: [],
}

const base = {
  barber: { membershipId: '3e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b', name: 'Ana' },
  service: { id: '2d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a', name: 'Barba' },
  priceCents: 3500,
  durationMinutes: 30,
  proposal: null,
  paymentMethod: 'on_site' as const,
  status: 'confirmed' as const,
}

/** CA9: Zé marcou uma barba na Capital (cliente) e atende a Bia na Navalha. */
const asClient: MyAppointment = {
  ...base,
  id: '5a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
  role: 'client',
  barbershop: capital,
  clientName: 'Zé',
  startsAt: '2026-11-30T13:00:00.000Z',
  endsAt: '2026-11-30T13:30:00.000Z',
  review: null,
}
/** O mesmo atendimento da Bia, como a Gestão vê (sem `role`). */
const biaAppointment: ScheduleAppointment = {
  ...base,
  id: '6b2c3d4e-5f6a-4b7c-9d8e-9f0a1b2c3d4e',
  barbershop: navalha,
  barber: { membershipId: '4f0a1b2c-3d4e-4f5a-8b6c-7d8e9f0a1b2c', name: 'Zé' },
  service: { id: '7c3d4e5f-6a7b-4c8d-8e9f-0a1b2c3d4e5f', name: 'Corte' },
  clientName: 'Bia',
  startsAt: '2026-11-30T14:00:00.000Z',
  endsAt: '2026-11-30T14:30:00.000Z',
}
const asBarber: MyAppointment = { ...biaAppointment, role: 'barber', review: null }

function api(options: { recent?: RecentBarbershopsResponse['barbershops']; requested?: string[] } = {}) {
  server.use(
    http.get('*/api/me', () => HttpResponse.json(ze)),
    http.get('*/api/invitations', () => HttpResponse.json({ invitations: [] })),
    http.get('*/api/platform-services', () => HttpResponse.json({ services: [] })),
    http.get('*/api/me/recent-barbershops', () => HttpResponse.json({ barbershops: options.recent ?? [] })),
    http.get('*/api/me/appointments', ({ request }) => {
      options.requested?.push(new URL(request.url).search)
      const onlyClient = new URL(request.url).searchParams.get('como') === 'cliente'
      return HttpResponse.json({ appointments: onlyClient ? [asClient] : [asClient, asBarber] })
    }),
  )
}

const cards = (wrapper: Awaited<ReturnType<typeof renderRoute>>['wrapper']) => wrapper.findAll('article')

describe('Agenda (R12)', () => {
  it('CA9: mostra os dois, distinguidos por texto como "Cliente" e "Atendendo"', async () => {
    api()
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => cards(wrapper).length === 2)

    const [first, second] = cards(wrapper)
    expect(first?.text()).toContain('Cliente')
    expect(first?.text()).toContain('com Ana na Capital')
    expect(second?.text()).toContain('Atendendo')
    expect(second?.text()).toContain('Bia na Navalha')
    expect(wrapper.text()).toContain('seg 30/11')
  })

  it('"Meus agendamentos" no Início abre a Agenda só com os de cliente', async () => {
    const requested: string[] = []
    api({ requested })
    const { wrapper, router } = await renderRoute('/')
    await waitUntil(() => wrapper.text().includes('Meus agendamentos'))

    await wrapper.findAll('a').find((link) => link.text().includes('Meus agendamentos'))?.trigger('click')
    await waitUntil(() => cards(wrapper).length === 1)

    expect(router.currentRoute.value.query).toEqual({ como: 'cliente' })
    expect(requested.at(-1)).toBe('?como=cliente')
    expect(cards(wrapper)[0]?.text()).toContain('Cliente')
  })

  it('"Atendendo" mostra só os que a pessoa atende', async () => {
    api()
    const { wrapper } = await renderRoute('/agenda?como=atendendo')
    await waitUntil(() => cards(wrapper).length === 1)

    expect(cards(wrapper)[0]?.text()).toContain('Atendendo')
  })

  it('Agenda aparece na navbar', async () => {
    api()
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('nav[aria-label="Principal"]').exists())

    expect(wrapper.get('nav[aria-label="Principal"]').text()).toContain('Agenda')
  })
})

describe('Recentes no Início (R4)', () => {
  it('lista as barbearias onde já agendou, na ordem da API, levando à página da barbearia', async () => {
    api({ recent: [capital, navalha] })
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('ul[aria-label="Recentes"]').exists())

    const recent = wrapper.get('ul[aria-label="Recentes"]')
    expect(recent.findAll('li').map((item) => item.find('.font-display').text())).toEqual(['Capital', 'Navalha'])
    expect(recent.get('a').attributes('href')).toBe(`/barbearias/${capital.id}/pagina`)
  })

  it('sem agendamento, o carrossel não aparece', async () => {
    api()
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.text().includes('Olá, Zé'))

    expect(wrapper.text()).not.toContain('Recentes')
  })
})

describe('agenda da barbearia na Gestão (R15)', () => {
  it('o gerente vê os agendamentos do dia de todos os barbeiros', async () => {
    api()
    server.use(
      http.get(`*/api/barbershops/${navalha.id}`, () =>
        HttpResponse.json({
          barbershop: {
            ...navalha,
            cep: '01310100',
            street: 'Avenida Paulista',
            number: '1578',
            complement: null,
            neighborhood: 'Bela Vista',
            city: 'São Paulo',
            state: 'SP',
          },
          roles: { manager: true, barber: false },
        } satisfies BarbershopResponse),
      ),
      http.get(`*/api/barbershops/${navalha.id}/appointments`, ({ request }) =>
        HttpResponse.json({
          date: new URL(request.url).searchParams.get('date') ?? '',
          appointments: [biaAppointment],
        } satisfies BarbershopScheduleResponse),
      ),
      http.get(`*/api/barbershops/${navalha.id}/services`, () => HttpResponse.json({ services: [] })),
      http.get(`*/api/barbershops/${navalha.id}/memberships`, () => HttpResponse.json({ memberships: [] })),
      http.get(`*/api/barbershops/${navalha.id}/invitations`, () => HttpResponse.json({ invitations: [] })),
    )
    const { wrapper } = await renderRoute(`/barbearias/${navalha.id}`)

    await waitUntil(() => wrapper.find('[data-testid="barbershop-schedule"]').exists())
    expect(wrapper.get('[data-testid="barbershop-schedule"]').text()).toContain('Bia com Zé')
  })
})
