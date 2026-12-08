import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { Cancellation, MeResponse, MyAppointment, NoticeListResponse } from '@shavey/contracts'
import { renderRoute, waitUntil } from '@/test/render'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const me: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé', email: 'ze@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [],
}

const appointmentId = '5a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d'
const mine = (role: 'client' | 'barber'): MyAppointment => ({
  id: appointmentId,
  role,
  barbershop: { id: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11', name: 'Navalha' },
  service: { id: '7c3d4e5f-6a7b-4c8d-8e9f-0a1b2c3d4e5f', name: 'Corte' },
  barber: { membershipId: '4f0a1b2c-3d4e-4f5a-8b6c-7d8e9f0a1b2c', name: 'Léo' },
  clientName: 'Zé',
  // No futuro: o botão some depois do horário.
  startsAt: '2099-12-07T13:00:00.000Z',
  endsAt: '2099-12-07T13:30:00.000Z',
  priceCents: 5000,
  durationMinutes: 30,
  proposal: null,
  paymentMethod: 'on_site',
  status: 'confirmed',
  review: null,
})

function api(role: 'client' | 'barber', cancellation: Cancellation, calls: string[] = []) {
  server.use(
    http.get('*/api/me', () => HttpResponse.json(me)),
    http.get('*/api/me/notices', () => HttpResponse.json({ notices: [], unreadCount: 0 } satisfies NoticeListResponse)),
    http.get('*/api/me/appointments', () => HttpResponse.json({ appointments: [mine(role)] })),
    http.get(`*/api/appointments/${appointmentId}/cancellation`, () => {
      calls.push('preview')
      return HttpResponse.json({ cancellation })
    }),
    http.post(`*/api/appointments/${appointmentId}/cancel`, () => {
      calls.push('cancel')
      return HttpResponse.json({ appointment: { id: appointmentId, status: 'cancelled' }, cancellation })
    }),
  )
}

const button = (wrapper: Awaited<ReturnType<typeof renderRoute>>['wrapper'], text: string) =>
  wrapper.findAll('button').find((candidate) => candidate.text() === text)

describe('cancelar na Agenda (spec 004, R1–R4)', () => {
  it('R4: o cliente vê, antes de confirmar, quanto fica em aberto se cancelar tarde; confirmar cancela', async () => {
    const calls: string[] = []
    api(
      'client',
      { refundablePercentage: 75, refundableCents: 3750, retainedCents: 1250, cancelledBy: 'client', paymentMethod: 'on_site' },
      calls,
    )
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => button(wrapper, 'Cancelar agendamento') !== undefined)

    await button(wrapper, 'Cancelar agendamento')?.trigger('click')
    await waitUntil(() => wrapper.find('[data-testid="cancellation-consequence"]').exists())
    expect(wrapper.get('[data-testid="cancellation-consequence"]').text()).toMatch(
      /cobrança em aberto de R\$\s12,50 \(25% do valor\)/,
    )
    expect(calls).toEqual(['preview'])

    await button(wrapper, 'Confirmar cancelamento')?.trigger('click')
    await waitUntil(() => calls.includes('cancel'))
  })

  it('depois do horário, não oferece cancelar', async () => {
    api('client', { refundablePercentage: 100, refundableCents: 5000, retainedCents: 0, cancelledBy: 'client', paymentMethod: 'on_site' })
    server.use(
      http.get('*/api/me/appointments', () =>
        HttpResponse.json({ appointments: [{ ...mine('client'), startsAt: '2020-12-07T13:00:00.000Z' }] }),
      ),
    )
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => wrapper.text().includes('Corte'))

    expect(button(wrapper, 'Cancelar agendamento')).toBeUndefined()
  })

  it('cancelando com antecedência, diz que é sem custo', async () => {
    api('client', { refundablePercentage: 100, refundableCents: 5000, retainedCents: 0, cancelledBy: 'client', paymentMethod: 'on_site' })
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => button(wrapper, 'Cancelar agendamento') !== undefined)

    await button(wrapper, 'Cancelar agendamento')?.trigger('click')

    await waitUntil(() => wrapper.text().includes('Cancelamento sem custo.'))
  })

  it('CA3: o barbeiro vê que o cliente recupera 100%; "Voltar" fecha a confirmação', async () => {
    api('barber', { refundablePercentage: 100, refundableCents: 5000, retainedCents: 0, cancelledBy: 'barber', paymentMethod: 'on_site' })
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => button(wrapper, 'Cancelar agendamento') !== undefined)

    await button(wrapper, 'Cancelar agendamento')?.trigger('click')
    await waitUntil(() => wrapper.text().includes('O cliente recupera 100% do valor.'))

    await button(wrapper, 'Voltar')?.trigger('click')
    expect(button(wrapper, 'Confirmar cancelamento')).toBeUndefined()
  })
})
