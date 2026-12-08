import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { Closure, MeResponse } from '@shavey/contracts'
import { renderRoute, waitUntil } from '@/test/render'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const navalha = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11'
const capital = '1c7a7b63-7b9f-4a8f-8e54-3b4d2c1e0f22'

const leo: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Léo', email: 'leo@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [
    { id: '9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f', barbershopId: navalha, barbershopName: 'Navalha', kind: 'fixed' },
    { id: '8b0c1d2e-3f4a-4b5c-9d6e-7f8a9b0c1d2e', barbershopId: capital, barbershopName: 'Capital', kind: 'fixed' },
  ],
}

const closure: Closure = {
  id: '7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d',
  barbershop: { id: capital, name: 'Capital' },
  startsAt: '2026-12-07T16:00:00.000Z',
  endsAt: '2026-12-07T21:00:00.000Z',
}

function api(me: MeResponse, calls: { method: string; body?: unknown }[] = []) {
  const closures: Closure[] = []
  server.use(
    http.get('*/api/me', () => HttpResponse.json(me)),
    http.get('*/api/me/notices', () => HttpResponse.json({ notices: [], unreadCount: 0 })),
    http.get('*/api/me/appointments', () => HttpResponse.json({ appointments: [] })),
    http.get('*/api/me/schedule-closures', () => HttpResponse.json({ closures })),
    http.post('*/api/me/schedule-closures', async ({ request }) => {
      const body = await request.json()
      calls.push({ method: 'POST', body })
      closures.push(closure)
      return HttpResponse.json({ closure, cancelledCount: 2 }, { status: 201 })
    }),
    http.delete(`*/api/me/schedule-closures/${closure.id}`, () => {
      calls.push({ method: 'DELETE' })
      closures.pop()
      return new HttpResponse(null, { status: 204 })
    }),
  )
}

const button = (wrapper: Awaited<ReturnType<typeof renderRoute>>['wrapper'], text: string) =>
  wrapper.findAll('button').find((candidate) => candidate.text() === text)

describe('fechar a agenda (spec 004, R13)', () => {
  it('CA9: fecha a Capital das 13:00 às 18:00, mostra quantos foram cancelados e lista o período', async () => {
    const calls: { method: string; body?: unknown }[] = []
    api(leo, calls)
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => button(wrapper, 'Fechar período') !== undefined)

    await button(wrapper, 'Fechar período')?.trigger('click')
    await wrapper.get('select').setValue(capital)
    const [start, end] = wrapper.findAll('input[type="datetime-local"]')
    await start?.setValue('2026-12-07T13:00')
    await end?.setValue('2026-12-07T18:00')
    await wrapper.get('form').trigger('submit')

    await waitUntil(() => wrapper.text().includes('2 agendamentos cancelados com reembolso integral ao cliente.'))
    expect(calls[0]).toEqual({
      method: 'POST',
      body: { barbershopId: capital, startsAt: '2026-12-07T13:00:00-03:00', endsAt: '2026-12-07T18:00:00-03:00' },
    })
    await waitUntil(() => wrapper.find('ul[aria-label="Períodos fechados"]').exists())
    expect(wrapper.get('ul[aria-label="Períodos fechados"]').text()).toMatch(/Capital.*seg 07\/12 13:00 até seg 07\/12 18:00/)
  })

  it('"Reabrir" remove o fechamento', async () => {
    const calls: { method: string; body?: unknown }[] = []
    api(leo, calls)
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => button(wrapper, 'Fechar período') !== undefined)
    await button(wrapper, 'Fechar período')?.trigger('click')
    const [start, end] = wrapper.findAll('input[type="datetime-local"]')
    await start?.setValue('2026-12-07T13:00')
    await end?.setValue('2026-12-07T18:00')
    await wrapper.get('form').trigger('submit')
    await waitUntil(() => button(wrapper, 'Reabrir') !== undefined)

    await button(wrapper, 'Reabrir')?.trigger('click')

    await waitUntil(() => calls.some((call) => call.method === 'DELETE'))
    expect(calls[0]?.body).toEqual({ startsAt: '2026-12-07T13:00:00-03:00', endsAt: '2026-12-07T18:00:00-03:00' })
  })

  it('quem não tem vínculo de barbeiro não vê "Fechar agenda"', async () => {
    api({ ...leo, memberships: [] })
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => wrapper.text().includes('Agenda zerada'))

    expect(wrapper.text()).not.toContain('Fechar agenda')
  })
})
