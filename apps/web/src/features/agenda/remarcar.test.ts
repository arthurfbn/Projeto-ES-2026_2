import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { MeResponse, MyAppointment, SlotsResponse } from '@shavey/contracts'
import { renderRoute, waitUntil } from '@/test/render'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
  vi.useRealTimers()
})
afterAll(() => server.close())

const me: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé', email: 'ze@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [],
}

const appointmentId = '5a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d'
const shopId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11'
const serviceId = '7c3d4e5f-6a7b-4c8d-8e9f-0a1b2c3d4e5f'
const leo = { membershipId: '4f0a1b2c-3d4e-4f5a-8b6c-7d8e9f0a1b2c', name: 'Léo' }

const appointment = (role: 'client' | 'barber', proposal: MyAppointment['proposal'] = null): MyAppointment => ({
  id: appointmentId,
  role,
  barbershop: { id: shopId, name: 'Navalha' },
  service: { id: serviceId, name: 'Corte' },
  barber: leo,
  clientName: 'Zé',
  startsAt: '2026-12-07T13:00:00.000Z',
  endsAt: '2026-12-07T13:30:00.000Z',
  priceCents: 5000,
  durationMinutes: 30,
  paymentMethod: 'on_site',
  status: 'confirmed',
  proposal,
  review: null,
})

const slots: SlotsResponse = {
  date: '2026-12-07',
  slots: [{ startsAt: '2026-12-07T18:00:00.000Z', barber: { ...leo, priceCents: 5000, durationMinutes: 30 } }],
  fromPriceCents: 5000,
  pricesDiffer: false,
}

function api(listed: MyAppointment, posts: { path: string; body: unknown }[] = []) {
  server.use(
    http.get('*/api/me', () => HttpResponse.json(me)),
    http.get('*/api/me/notices', () => HttpResponse.json({ notices: [], unreadCount: 0 })),
    http.get('*/api/me/appointments', () => HttpResponse.json({ appointments: [listed] })),
    http.get(`*/api/barbershops/${shopId}/services/${serviceId}/slots`, () => HttpResponse.json(slots)),
    http.post(`*/api/appointments/${appointmentId}/*`, async ({ request }) => {
      posts.push({ path: new URL(request.url).pathname.split(`${appointmentId}/`)[1] ?? '', body: await request.json() })
      return HttpResponse.json({
        appointment: { id: appointmentId, startsAt: '2026-12-07T18:00:00.000Z', endsAt: '2026-12-07T18:30:00.000Z', proposal: null },
      })
    }),
  )
}

const button = (wrapper: Awaited<ReturnType<typeof renderRoute>>['wrapper'], text: string) =>
  wrapper.findAll('button').find((candidate) => candidate.text() === text)

async function render() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-07T08:00:00-03:00'))
  return (await renderRoute('/agenda')).wrapper
}

describe('remarcação (spec 004, R14, R15)', () => {
  it('CA10: o cliente escolhe outro horário livre e confirma a remarcação', async () => {
    const posts: { path: string; body: unknown }[] = []
    api(appointment('client'), posts)
    const wrapper = await render()
    await waitUntil(() => button(wrapper, 'Remarcar') !== undefined)

    await button(wrapper, 'Remarcar')?.trigger('click')
    await waitUntil(() => wrapper.find('ul[aria-label="Horários para remarcar"]').exists())
    expect(wrapper.text()).toContain('Dá para remarcar até 1h antes do horário.')
    await wrapper.get('ul[aria-label="Horários para remarcar"] button').trigger('click')
    await button(wrapper, 'Confirmar remarcação')?.trigger('click')

    await waitUntil(() => posts.length === 1)
    expect(posts[0]).toEqual({ path: 'reschedule', body: { startsAt: '2026-12-07T18:00:00.000Z' } })
  })

  it('CA11: o barbeiro propõe um novo horário', async () => {
    const posts: { path: string; body: unknown }[] = []
    api(appointment('barber'), posts)
    const wrapper = await render()
    await waitUntil(() => button(wrapper, 'Propor novo horário') !== undefined)

    await button(wrapper, 'Propor novo horário')?.trigger('click')
    await waitUntil(() => wrapper.find('ul[aria-label="Horários para remarcar"]').exists())
    await wrapper.get('ul[aria-label="Horários para remarcar"] button').trigger('click')
    await button(wrapper, 'Enviar proposta')?.trigger('click')

    await waitUntil(() => posts.length === 1)
    expect(posts[0]?.path).toBe('reschedule-proposal')
  })

  it('CA11: com proposta pendente, o cliente vê o novo horário e aceita', async () => {
    const posts: { path: string; body: unknown }[] = []
    api(appointment('client', { startsAt: '2026-12-07T19:00:00.000Z', endsAt: '2026-12-07T19:30:00.000Z' }), posts)
    const wrapper = await render()
    await waitUntil(() => wrapper.find('[data-testid="reschedule-proposal"]').exists())

    expect(wrapper.get('[data-testid="reschedule-proposal"]').text()).toContain('seg 07/12 às 16:00')
    await button(wrapper, 'Aceitar')?.trigger('click')

    await waitUntil(() => posts.length === 1)
    expect(posts[0]?.path).toBe('reschedule-proposal/accept')
  })

  it('proposta para antes do horário atual: o prazo para responder é o horário proposto', async () => {
    api(appointment('client', { startsAt: '2026-12-07T12:00:00.000Z', endsAt: '2026-12-07T12:30:00.000Z' }))
    const wrapper = await render()
    await waitUntil(() => wrapper.find('[data-testid="reschedule-proposal"]').exists())

    expect(wrapper.get('[data-testid="reschedule-proposal"]').text()).toContain('Responda até seg 07/12 às 09:00')
  })

  it('com proposta pendente, o barbeiro vê que está aguardando e não propõe outra', async () => {
    api(appointment('barber', { startsAt: '2026-12-07T19:00:00.000Z', endsAt: '2026-12-07T19:30:00.000Z' }))
    const wrapper = await render()
    await waitUntil(() => wrapper.find('[data-testid="reschedule-proposal"]').exists())

    expect(wrapper.get('[data-testid="reschedule-proposal"]').text()).toContain('aguardando o cliente')
    expect(button(wrapper, 'Propor novo horário')).toBeUndefined()
  })
})
