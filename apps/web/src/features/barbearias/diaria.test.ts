import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { BarbershopResponse, CommissionRule, GigConflict, MeResponse, ReceivedInvitation } from '@shavey/contracts'
import { renderRoute, settle, waitUntil } from '@/test/render'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const ana: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Ana', email: 'ana@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [],
}
const shopId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11'
const navalhaId = '1c7a7b63-7b9f-4a8f-8e54-3b4d2c1e0f22'
const ruleId = '55555555-5555-4555-8555-555555555555'

const capital: BarbershopResponse = {
  barbershop: {
    id: shopId,
    name: 'Capital',
    cep: '01310100',
    street: 'Avenida Paulista',
    number: '1578',
    complement: null,
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
  },
  roles: { manager: true, barber: false },
}

const rule = (id: string, name: string, weekdays: number[]): CommissionRule => ({
  id,
  name,
  service: null,
  terms: { kind: 'percentage', percentageBp: 4000 },
  durationDays: null,
  weekdays,
})

type Wrapper = Awaited<ReturnType<typeof renderRoute>>['wrapper']

const fieldIn = (wrapper: Wrapper, label: string, selector: string) => {
  const found = wrapper.findAll('label').find((l) => l.text().startsWith(label))
  if (!found) throw new Error(`campo ${label} não encontrado`)
  return found.get<HTMLInputElement>(selector)
}

describe('gerente convida para uma diária (R17)', () => {
  it('escolhe Diária, data, período e uma regra que vale no dia; o convite vai para a rota de diária', async () => {
    const calls: unknown[] = []
    server.use(
      http.get('*/api/me', () => HttpResponse.json(ana)),
      http.get('*/api/invitations', () => HttpResponse.json({ invitations: [] })),
      http.get(`*/api/barbershops/${shopId}`, () => HttpResponse.json(capital)),
      http.get(`*/api/barbershops/${shopId}/services`, () => HttpResponse.json({ services: [] })),
      http.get(`*/api/barbershops/${shopId}/memberships`, () => HttpResponse.json({ memberships: [] })),
      http.get(`*/api/barbershops/${shopId}/invitations`, () => HttpResponse.json({ invitations: [] })),
      http.get(`*/api/barbershops/${shopId}/commission-rules`, () =>
        HttpResponse.json({ rules: [rule(ruleId, 'Diária 40%', [6]), rule('66666666-6666-4666-8666-666666666666', 'Dias úteis', [1, 2, 3, 4, 5])] }),
      ),
      http.post(`*/api/barbershops/${shopId}/gig-invitations`, async ({ request }) => {
        calls.push(await request.json())
        return HttpResponse.json(
          {
            invitation: {
              id: '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
              kind: 'gig',
              isExclusive: false,
              status: 'pending',
              expiresAt: '2026-12-12T12:00:00.000Z',
            },
          },
          { status: 201 },
        )
      }),
    )
    const { wrapper } = await renderRoute(`/barbearias/${shopId}`)
    await waitUntil(() => wrapper.text().includes('Enviar convite'))

    const emailLabel = wrapper.findAll('label').find((l) => l.text() === 'E-mail de quem você quer convidar')
    await wrapper.get<HTMLInputElement>(`#${emailLabel?.attributes('for')}`).setValue('leo@exemplo.com')
    await fieldIn(wrapper, 'Diária', 'input[type="radio"]').setValue(true)
    await settle()
    await fieldIn(wrapper, 'Data', 'input').setValue('2026-12-12')
    await settle()
    const options = fieldIn(wrapper, 'Regra de comissão', 'select').findAll('option').map((option) => option.text())
    expect(options).toEqual(['Escolha uma regra do catálogo', 'Diária 40%'])
    await fieldIn(wrapper, 'Regra de comissão', 'select').setValue(ruleId)
    await wrapper.get('form[aria-label="Convidar para a equipe"]').trigger('submit')
    await waitUntil(() => wrapper.text().includes('Convite de diária enviado'))

    expect(calls).toEqual([
      { email: 'leo@exemplo.com', date: '2026-12-12', startMinute: 540, endMinute: 1080, commissionRuleId: ruleId },
    ])
    expect(wrapper.get('[role="status"]').text()).toBe('Convite de diária enviado para leo@exemplo.com. Vale até 12/12.')
  })
})

const gigInvitation: ReceivedInvitation = {
  id: '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  barbershopId: shopId,
  barbershopName: 'Capital',
  kind: 'gig',
  isExclusive: false,
  expiresAt: '2026-12-12T12:00:00.000Z',
  gig: { date: '2026-12-12', startMinute: 540, endMinute: 1080, ruleName: 'Diária 40%' },
}

const navalhaConflict: GigConflict = {
  barbershopId: navalhaId,
  barbershopName: 'Navalha',
  intervals: [{ startsAt: '2026-12-12T12:00:00.000Z', endsAt: '2026-12-12T15:00:00.000Z' }],
  appointments: [
    { id: '8b0c1d2e-3f4a-4b5c-9d6e-7f8a9b0c1d2e', startsAt: '2026-12-12T13:00:00.000Z', endsAt: '2026-12-12T13:30:00.000Z' },
  ],
}

/** Léo no Início com o convite de diária; registra o que a tela envia. */
function inviteeApi(conflicts: GigConflict[]) {
  let invitations = [gigInvitation]
  const calls: Array<{ action: string; body?: unknown }> = []
  server.use(
    http.get('*/api/me', () => HttpResponse.json({ ...ana, user: { ...ana.user, name: 'Léo' } })),
    http.get('*/api/invitations', () => HttpResponse.json({ invitations })),
    http.get('*/api/invitations/:invitationId/conflicts', () => HttpResponse.json({ conflicts })),
    http.post('*/api/invitations/:invitationId/accept', async ({ request }) => {
      calls.push({ action: 'accept', body: await request.json() })
      invitations = []
      return HttpResponse.json({ barbershopId: shopId, kind: 'gig' })
    }),
    http.post('*/api/invitations/:invitationId/decline', () => {
      calls.push({ action: 'decline' })
      invitations = []
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return calls
}

const button = (wrapper: Wrapper, text: string) => {
  const found = wrapper.findAll('button').find((b) => b.text() === text)
  if (!found) throw new Error(`botão ${text} não encontrado`)
  return found
}

describe('convidado aceita a diária resolvendo conflitos (R18, CA12)', () => {
  it('mostra a diária no convite; com conflito, a tela lista a barbearia, o trecho e o agendamento; fechar a agenda aceita', async () => {
    const calls = inviteeApi([navalhaConflict])
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('[data-testid="invitation-list"]').exists())
    expect(wrapper.get('[data-testid="invitation-list"]').text()).toContain(
      'Diária · 12/12, 09:00–18:00 · comissão: Diária 40%',
    )

    await wrapper.get('button[aria-label="Aceitar convite de Capital"]').trigger('click')
    await waitUntil(() => wrapper.find('[data-testid="gig-conflicts"]').exists())
    const screen = wrapper.get('[data-testid="gig-conflicts"]').text()
    expect(screen).toContain('Navalha')
    expect(screen).toContain('Agenda fechada: 09:00–12:00')
    expect(screen).toContain('1 agendamento cancelado: 10:00–10:30')
    expect(calls).toEqual([])

    await button(wrapper, 'Fechar a agenda e aceitar').trigger('click')
    await waitUntil(() => wrapper.text().includes('Diária aceita.'))
    expect(calls).toEqual([{ action: 'accept', body: { confirmLeave: false, closeConflicts: true } }])
    expect(wrapper.get('[role="status"]').text()).toBe('Diária aceita. Capital já está em Meus vínculos.')
  })

  it('recusar na tela de conflitos não fecha nada', async () => {
    const calls = inviteeApi([navalhaConflict])
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('[data-testid="invitation-list"]').exists())

    await wrapper.get('button[aria-label="Aceitar convite de Capital"]').trigger('click')
    await waitUntil(() => wrapper.find('[data-testid="gig-conflicts"]').exists())
    await button(wrapper, 'Recusar diária').trigger('click')
    await waitUntil(() => wrapper.text().includes('Convite de Capital recusado.'))

    expect(calls).toEqual([{ action: 'decline' }])
  })

  it('sem conflito, aceita direto', async () => {
    const calls = inviteeApi([])
    const { wrapper } = await renderRoute('/')
    await waitUntil(() => wrapper.find('[data-testid="invitation-list"]').exists())

    await wrapper.get('button[aria-label="Aceitar convite de Capital"]').trigger('click')
    await waitUntil(() => wrapper.text().includes('Diária aceita.'))

    expect(wrapper.find('[data-testid="gig-conflicts"]').exists()).toBe(false)
    expect(calls).toEqual([{ action: 'accept', body: { confirmLeave: false, closeConflicts: false } }])
  })
})
