import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { MeResponse, OutstandingChargesResponse } from '@shavey/contracts'
import { renderRoute, waitUntil } from '@/test/render'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const ze: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé', email: 'ze@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [],
}

/** Não compareceu ao Corte de R$ 50 na Navalha, segunda 30/11 às 10:00. */
const noShow: OutstandingChargesResponse = {
  charges: [
    {
      id: '1d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f60',
      amountCents: 5000,
      reason: 'no_show',
      createdAt: '2026-11-30T13:05:00.000Z',
      barbershop: { id: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11', name: 'Navalha' },
      appointment: { id: '5a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d', startsAt: '2026-11-30T13:00:00.000Z', serviceName: 'Corte' },
    },
  ],
  totalCents: 5000,
}

function api(charges: OutstandingChargesResponse) {
  server.use(
    http.get('*/api/me', () => HttpResponse.json(ze)),
    http.get('*/api/invitations', () => HttpResponse.json({ invitations: [] })),
    http.get('*/api/platform-services', () => HttpResponse.json({ services: [] })),
    http.get('*/api/me/recent-barbershops', () => HttpResponse.json({ barbershops: [] })),
    http.get('*/api/me/outstanding-charges', () => HttpResponse.json(charges)),
  )
}

describe('cobranças em aberto no Início (spec 004, R7)', () => {
  it('o cliente vê valor, barbearia, agendamento e motivo de cada cobrança, e o total', async () => {
    api(noShow)
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('[data-testid="outstanding-charges"]').exists())

    const text = wrapper.get('[data-testid="outstanding-charges"]').text()
    expect(text).toContain('Cobranças em aberto')
    expect(text).toMatch(/R\$\s50,00/)
    expect(text).toContain('Navalha')
    expect(text).toContain('Corte')
    expect(text).toContain('30/11')
    expect(text).toContain('Não compareceu')
  })

  it('sem cobrança, a seção não aparece', async () => {
    api({ charges: [], totalCents: 0 })
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.text().includes('Zé') || wrapper.find('main').exists())

    expect(wrapper.find('[data-testid="outstanding-charges"]').exists()).toBe(false)
  })
})
