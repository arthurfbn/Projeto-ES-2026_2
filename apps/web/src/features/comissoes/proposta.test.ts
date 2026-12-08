import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { CommissionActivation, CommissionProposal, MeResponse } from '@shavey/contracts'
import { renderRoute, waitUntil } from '@/test/render'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const shop = { id: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11', name: 'Navalha' }
const membershipId = '4f0a1b2c-3d4e-4f5a-8b6c-7d8e9f0a1b2c'
const bia: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Bia', email: 'bia@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [{ id: membershipId, barbershopId: shop.id, barbershopName: shop.name, kind: 'fixed' }],
}

const promo: CommissionActivation = {
  id: '2e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a71',
  rule: {
    id: '3f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b82',
    name: 'Promo 35%',
    service: null,
    terms: { kind: 'percentage', percentageBp: 3500 },
    durationDays: null,
    weekdays: [],
  },
  startsOn: '2026-12-10',
  endsOn: null,
  status: 'scheduled',
  effective: false,
  acceptance: 'pending',
}

function api(initial: CommissionProposal[]) {
  let proposals = initial
  const answered: string[] = []
  server.use(
    http.get('*/api/me', () => HttpResponse.json(bia)),
    http.get('*/api/me/notices', () => HttpResponse.json({ notices: [], unreadCount: 0 })),
    http.get('*/api/invitations', () => HttpResponse.json({ invitations: [] })),
    http.get('*/api/platform-services', () => HttpResponse.json({ services: [] })),
    http.get('*/api/me/recent-barbershops', () => HttpResponse.json({ barbershops: [] })),
    http.get('*/api/me/outstanding-charges', () => HttpResponse.json({ charges: [], totalCents: 0 })),
    http.get('*/api/me/commission-proposals', () => HttpResponse.json({ proposals })),
    http.post('*/api/me/commission-proposals/:activationId/:answer', ({ params }) => {
      answered.push(`${String(params.answer)} ${String(params.activationId)}`)
      proposals = []
      return HttpResponse.json({ activation: { ...promo, acceptance: params.answer === 'accept' ? 'accepted' : 'declined' } })
    }),
  )
  return answered
}

describe('proposta de comissão no Início (spec 003, R18b, R18c)', () => {
  it('mostra a proposta com o prazo e, ao aceitar, ela some', async () => {
    const answered = api([{ activation: promo, membershipId, barbershop: shop, respondBy: '2026-12-10' }])
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('[data-testid="commission-proposals"]').exists())

    const text = wrapper.get('[data-testid="commission-proposals"]').text()
    expect(text).toContain('Navalha · Promo 35%')
    expect(text).toContain('responda até 10/12/2026')

    await wrapper.findAll('button').find((button) => button.text() === 'Aceitar')?.trigger('click')
    await waitUntil(() => !wrapper.find('[data-testid="commission-proposals"]').exists())
    expect(answered).toEqual([`accept ${promo.id}`])
  })

  it('sem proposta, a seção não aparece', async () => {
    api([])
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('main').exists())
    expect(wrapper.find('[data-testid="commission-proposals"]').exists()).toBe(false)
  })
})
