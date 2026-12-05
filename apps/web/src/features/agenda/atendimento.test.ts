import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { AppointmentStatus, MeResponse, MyAppointment } from '@shavey/contracts'
import { renderRoute, waitUntil } from '@/test/render'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const me: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Léo', email: 'leo@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [],
}

const appointmentId = '6b2c3d4e-5f6a-4b7c-9d8e-9f0a1b2c3d4e'
const attending = (status: AppointmentStatus): MyAppointment => ({
  id: appointmentId,
  role: 'barber',
  review: null,
  barbershop: { id: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11', name: 'Navalha' },
  service: { id: '7c3d4e5f-6a7b-4c8d-8e9f-0a1b2c3d4e5f', name: 'Corte' },
  barber: { membershipId: '4f0a1b2c-3d4e-4f5a-8b6c-7d8e9f0a1b2c', name: 'Léo' },
  clientName: 'Zé',
  startsAt: '2026-11-30T13:00:00.000Z',
  endsAt: '2026-11-30T13:30:00.000Z',
  priceCents: 5000,
  durationMinutes: 30,
  proposal: null,
  paymentMethod: 'on_site',
  status,
})
const asClient: MyAppointment = { ...attending('confirmed'), id: '5a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d', role: 'client' }

function api(status: AppointmentStatus, posts: { action: string; body: unknown }[] = []) {
  server.use(
    http.get('*/api/me', () => HttpResponse.json(me)),
    http.get('*/api/me/appointments', () => HttpResponse.json({ appointments: [asClient, attending(status)] })),
    http.post(`*/api/appointments/${appointmentId}/:action`, async ({ params, request }) => {
      const body = await request.json()
      posts.push({ action: String(params.action), body })
      if (params.action === 'start') {
        return HttpResponse.json(
          { error: 'TOO_EARLY_TO_START', message: 'Só dá para iniciar a partir de 15 minutos antes do horário.' },
          { status: 409 },
        )
      }
      if (params.action === 'complete' && !(body as { method?: string }).method) {
        return HttpResponse.json(
          { error: 'PAYMENT_METHOD_REQUIRED', message: 'Informe a forma de pagamento: dinheiro, cartão ou Pix.' },
          { status: 400 },
        )
      }
      return HttpResponse.json({ appointment: { id: appointmentId, status: 'completed' } })
    }),
  )
}

const button = (wrapper: Awaited<ReturnType<typeof renderRoute>>['wrapper'], text: string) =>
  wrapper.findAll('button').find((candidate) => candidate.text() === text)

describe('atendimento na Agenda (R13, R14)', () => {
  it('só o que a pessoa atende tem Iniciar e Não compareceu; o de cliente não tem ações', async () => {
    api('confirmed')
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => wrapper.findAll('article').length === 2)

    const [client, barber] = wrapper.findAll('article')
    expect(client?.text()).not.toContain('Iniciar')
    expect(barber?.text()).toContain('Iniciar')
    expect(barber?.text()).toContain('Não compareceu')
  })

  it('CA10: iniciar cedo demais mostra o motivo que a API devolve', async () => {
    const posts: { action: string; body: unknown }[] = []
    api('confirmed', posts)
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => button(wrapper, 'Iniciar') !== undefined)

    await button(wrapper, 'Iniciar')?.trigger('click')

    await waitUntil(() => wrapper.text().includes('Só dá para iniciar a partir de 15 minutos antes do horário.'))
    expect(posts).toEqual([{ action: 'start', body: {} }])
  })

  it('CA11: concluir sem a forma mostra o erro; com Pix e gorjeta de R$ 5, envia preço + gorjeta', async () => {
    const posts: { action: string; body: unknown }[] = []
    api('in_progress', posts)
    const { wrapper } = await renderRoute('/agenda')
    await waitUntil(() => button(wrapper, 'Concluir') !== undefined)
    await button(wrapper, 'Concluir')?.trigger('click')

    await wrapper.get('form[aria-label="Concluir Corte"]').trigger('submit')
    await waitUntil(() => wrapper.text().includes('Informe a forma de pagamento: dinheiro, cartão ou Pix.'))

    const form = wrapper.get('form[aria-label="Concluir Corte"]')
    await form.findAll('input[type="radio"]')[2]?.setValue(true)
    await form.get('input[inputmode="decimal"]').setValue('5')
    expect(wrapper.get('[data-testid="completion-total"]').text()).toMatch(/R\$\s50,00\s+\+ gorjeta R\$\s5,00 = R\$\s55,00/)
    await form.trigger('submit')

    await waitUntil(() => posts.length === 2)
    expect(posts.at(-1)).toEqual({ action: 'complete', body: { method: 'pix', tipCents: 500 } })
  })
})
