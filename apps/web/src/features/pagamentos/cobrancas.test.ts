import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import type {
  BarbershopChargesResponse,
  ChargeDisputeListResponse,
  ClientBlockListResponse,
  MeResponse,
  OutstandingChargesResponse,
} from '@shavey/contracts'
import { goToExternal } from '@/lib/navigation'
import { renderRoute, settle, waitUntil } from '@/test/render'
import BarbershopCharges from './components/BarbershopCharges.vue'
import ChargeDisputes from './components/ChargeDisputes.vue'
import ClientBlocks from './components/ClientBlocks.vue'

const mountWithQuery = <P extends object>(component: Parameters<typeof mount>[0], props: P) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return mount(component, { props, global: { plugins: [[VueQueryPlugin, { queryClient }]] }, attachTo: document.body })
}

vi.mock('@/lib/navigation', () => ({ goToExternal: vi.fn() }))

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
  vi.mocked(goToExternal).mockClear()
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
      dispute: null,
    },
  ],
  totalCents: 5000,
}

function api(charges: OutstandingChargesResponse) {
  const posted: string[] = []
  server.use(
    http.post('*/api/outstanding-charges/:chargeId/checkout', ({ params }) => {
      posted.push(String(params.chargeId))
      return HttpResponse.json({ checkoutUrl: `https://checkout.stripe.test/pay/${String(params.chargeId)}` })
    }),
    http.get('*/api/me', () => HttpResponse.json(ze)),
    http.get('*/api/invitations', () => HttpResponse.json({ invitations: [] })),
    http.get('*/api/platform-services', () => HttpResponse.json({ services: [] })),
    http.get('*/api/me/recent-barbershops', () => HttpResponse.json({ barbershops: [] })),
    http.get('*/api/me/outstanding-charges', () => HttpResponse.json(charges)),
  )
  return posted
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

describe('quitação (spec 004, R9)', () => {
  it('no Início, "Pagar online" abre o pagamento da cobrança no provedor', async () => {
    const posted = api(noShow)
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('[data-testid="outstanding-charges"]').exists())

    const pay = wrapper.findAll('button').find((candidate) => candidate.text() === 'Pagar online')
    await pay?.trigger('click')
    await waitUntil(() => vi.mocked(goToExternal).mock.calls.length === 1)

    const chargeId = noShow.charges[0]?.id ?? ''
    expect(posted).toEqual([chargeId])
    expect(goToExternal).toHaveBeenCalledWith(`https://checkout.stripe.test/pay/${chargeId}`)
  })

  it('na barbearia, o gerente ou o barbeiro registra a quitação no local com a forma de pagamento', async () => {
    const shopId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11'
    let charges: BarbershopChargesResponse['charges'] = (noShow.charges as BarbershopChargesResponse['charges']).map(
      (charge) => ({ ...charge, clientName: 'Zé' }),
    )
    const settled: unknown[] = []
    server.use(
      http.get(`*/api/barbershops/${shopId}/outstanding-charges`, () => HttpResponse.json({ charges })),
      http.post(`*/api/barbershops/${shopId}/outstanding-charges/:chargeId/settle`, async ({ request, params }) => {
        settled.push({ chargeId: params.chargeId, body: await request.json() })
        charges = []
        return HttpResponse.json({ charge: { id: params.chargeId, status: 'settled' } })
      }),
    )
    const wrapper = mountWithQuery(BarbershopCharges, { barbershopId: shopId, as: 'manager' })
    await waitUntil(() => wrapper.text().includes('Zé'))

    expect(wrapper.text()).toContain('Não compareceu')
    await wrapper.findAll('button').find((candidate) => candidate.text() === 'Registrar quitação')?.trigger('click')
    await settle()
    await wrapper.get('select').setValue('pix')
    await wrapper.findAll('button').find((candidate) => candidate.text() === 'Confirmar')?.trigger('click')
    await waitUntil(() => wrapper.text().includes('Nenhuma cobrança em aberto.'))

    expect(settled).toEqual([{ chargeId: noShow.charges[0]?.id, body: { method: 'pix' } }])
    wrapper.unmount()
  })
})

describe('bloqueio manual (spec 004, R10, R11)', () => {
  const shopId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11'
  const chargeId = noShow.charges[0]?.id ?? ''

  it('o gerente bloqueia o cliente na barbearia a partir da cobrança; o barbeiro, só para ele', async () => {
    const posted: unknown[] = []
    server.use(
      http.get(`*/api/barbershops/${shopId}/outstanding-charges`, () =>
        HttpResponse.json({ charges: noShow.charges.map((charge) => ({ ...charge, clientName: 'Zé' })) }),
      ),
      http.post(`*/api/barbershops/${shopId}/blocks`, async ({ request }) => {
        const body = (await request.json()) as { scope: 'barbershop' | 'barber' }
        posted.push(body)
        return HttpResponse.json(
          {
            block: {
              id: '2e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a71',
              scope: body.scope,
              client: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé' },
              barber: null,
              createdAt: '2026-11-30T13:10:00.000Z',
              chargeSettledAt: null,
            },
          },
          { status: 201 },
        )
      }),
    )
    const asManager = mountWithQuery(BarbershopCharges, { barbershopId: shopId, as: 'manager' })
    await waitUntil(() => asManager.text().includes('Zé'))
    await asManager.findAll('button').find((candidate) => candidate.text() === 'Bloquear na barbearia')?.trigger('click')
    await waitUntil(() => asManager.text().includes('Zé bloqueado.'))
    asManager.unmount()

    const asBarber = mountWithQuery(BarbershopCharges, { barbershopId: shopId, as: 'barber' })
    await waitUntil(() => asBarber.text().includes('Zé'))
    await asBarber.findAll('button').find((candidate) => candidate.text() === 'Bloquear para mim')?.trigger('click')
    await waitUntil(() => posted.length === 2)

    expect(posted).toEqual([
      { chargeId, scope: 'barbershop' },
      { chargeId, scope: 'barber' },
    ])
    asBarber.unmount()
  })

  it('CA7: a lista mostra o alcance e "cobrança quitada em <data>"; desbloquear libera', async () => {
    let blocks: ClientBlockListResponse['blocks'] = [
      {
        id: '2e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a71',
        scope: 'barbershop',
        client: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé' },
        barber: null,
        createdAt: '2026-11-30T13:10:00.000Z',
        chargeSettledAt: '2026-12-01T15:00:00.000Z',
      },
    ]
    const removed: string[] = []
    server.use(
      http.get(`*/api/barbershops/${shopId}/blocks`, () => HttpResponse.json({ blocks })),
      http.delete(`*/api/barbershops/${shopId}/blocks/:blockId`, ({ params }) => {
        removed.push(String(params.blockId))
        blocks = []
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const wrapper = mountWithQuery(ClientBlocks, { barbershopId: shopId })
    await waitUntil(() => wrapper.text().includes('Zé'))

    expect(wrapper.text()).toContain('Na barbearia')
    expect(wrapper.text()).toContain('cobrança quitada em 01/12')
    await wrapper.findAll('button').find((candidate) => candidate.text() === 'Desbloquear')?.trigger('click')
    await settle()
    await waitUntil(() => wrapper.text().includes('Nenhum cliente bloqueado.'))

    expect(removed).toEqual(['2e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a71'])
    wrapper.unmount()
  })
})

describe('contestação (spec 004, R12)', () => {
  const chargeId = noShow.charges[0]?.id ?? ''

  it('no Início, o cliente contesta com um comentário; depois vê "Contestação em análise"', async () => {
    api(noShow)
    let current = noShow
    const opened: unknown[] = []
    server.use(
      http.get('*/api/me/outstanding-charges', () => HttpResponse.json(current)),
      http.post(`*/api/outstanding-charges/${chargeId}/disputes`, async ({ request }) => {
        opened.push(await request.json())
        const dispute = { id: '3f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b82', status: 'open' as const }
        current = { ...noShow, charges: noShow.charges.map((charge) => ({ ...charge, dispute })) }
        return HttpResponse.json({ dispute }, { status: 201 })
      }),
    )
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('[data-testid="outstanding-charges"]').exists())

    await wrapper.findAll('button').find((candidate) => candidate.text() === 'Contestar')?.trigger('click')
    await settle()
    await wrapper.get('textarea').setValue('Paguei em dinheiro ao Léo.')
    await wrapper.findAll('button').find((candidate) => candidate.text() === 'Enviar contestação')?.trigger('click')
    await waitUntil(() => wrapper.text().includes('Contestação em análise'))

    expect(opened).toEqual([{ note: 'Paguei em dinheiro ao Léo.' }])
    expect(wrapper.findAll('button').some((candidate) => candidate.text() === 'Contestar')).toBe(false)
  })

  it('CA8: na Gestão, o gerente vê o que o cliente disse e aceita informando a forma de pagamento', async () => {
    const shopId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11'
    const charge = noShow.charges[0]
    if (!charge) throw new Error('sem cobrança')
    let disputes: ChargeDisputeListResponse['disputes'] = [
      {
        id: '3f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b82',
        status: 'open',
        note: 'Paguei em dinheiro ao Léo.',
        createdAt: '2026-11-30T13:20:00.000Z',
        client: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé' },
        charge: {
          id: charge.id,
          amountCents: charge.amountCents,
          reason: charge.reason,
          createdAt: charge.createdAt,
          barbershop: charge.barbershop,
          appointment: charge.appointment,
        },
      },
    ]
    const decided: unknown[] = []
    server.use(
      http.get(`*/api/barbershops/${shopId}/disputes`, () => HttpResponse.json({ disputes })),
      http.post(`*/api/barbershops/${shopId}/disputes/:disputeId/accept`, async ({ request, params }) => {
        decided.push({ disputeId: params.disputeId, body: await request.json() })
        disputes = []
        return HttpResponse.json({ dispute: { id: params.disputeId, status: 'accepted' } })
      }),
    )
    const wrapper = mountWithQuery(ChargeDisputes, { barbershopId: shopId })
    await waitUntil(() => wrapper.text().includes('Zé'))

    expect(wrapper.text()).toContain('Paguei em dinheiro ao Léo.')
    await wrapper.get('select').setValue('pix')
    await wrapper.findAll('button').find((candidate) => candidate.text() === 'Aceitar')?.trigger('click')
    await waitUntil(() => wrapper.text().includes('Nenhuma contestação para decidir.'))

    expect(decided).toEqual([{ disputeId: '3f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b82', body: { method: 'pix' } }])
    wrapper.unmount()
  })
})
