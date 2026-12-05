import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { MeResponse, NoticeListResponse } from '@shavey/contracts'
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

const notice = {
  id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  kind: 'appointment_cancelled' as const,
  message: 'Cancelado pelo cliente: Corte de Zé com Léo na Navalha, seg., 07/12, 10:00.',
  barbershopId: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11',
  appointmentId: '5a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
  createdAt: '2026-12-06T23:00:00.000Z',
}

/** Um aviso não lido até alguém marcar como lido. */
function api(state: { read: boolean }) {
  server.use(
    http.get('*/api/me', () => HttpResponse.json(me)),
    http.get('*/api/invitations', () => HttpResponse.json({ invitations: [] })),
    http.get('*/api/platform-services', () => HttpResponse.json({ services: [] })),
    http.get('*/api/me/recent-barbershops', () => HttpResponse.json({ barbershops: [] })),
    http.get('*/api/me/notices', () =>
      HttpResponse.json({
        notices: [{ ...notice, read: state.read }],
        unreadCount: state.read ? 0 : 1,
      } satisfies NoticeListResponse),
    ),
    http.post('*/api/me/notices/read', () => {
      state.read = true
      return new HttpResponse(null, { status: 204 })
    }),
  )
}

describe('avisos (spec 004, R5)', () => {
  it('CA4: a navbar mostra o número de avisos não lidos', async () => {
    api({ read: false })
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('[data-testid="unread-notices"]').exists())

    expect(wrapper.get('[data-testid="unread-notices"]').text()).toBe('1 não lidos')
  })

  it('abrir Avisos mostra a mensagem como nova e marca tudo como lido', async () => {
    const state = { read: false }
    api(state)
    const { wrapper } = await renderRoute('/avisos')
    await waitUntil(() => wrapper.text().includes('Cancelado pelo cliente: Corte de Zé'))

    expect(wrapper.get('ul[aria-label="Lista de avisos"]').text()).toContain('Novo')
    await waitUntil(() => state.read)
  })

  it('sem avisos, diz que não há nada', async () => {
    server.use(
      http.get('*/api/me', () => HttpResponse.json(me)),
      http.get('*/api/me/notices', () => HttpResponse.json({ notices: [], unreadCount: 0 })),
      http.post('*/api/me/notices/read', () => new HttpResponse(null, { status: 204 })),
    )
    const { wrapper } = await renderRoute('/avisos')

    await waitUntil(() => wrapper.text().includes('Nenhum aviso por aqui.'))
  })
})
