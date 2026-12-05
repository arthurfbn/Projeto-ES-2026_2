import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { MeResponse, MyAppointment, Review } from '@shavey/contracts'
import { renderRoute, settle, waitUntil } from '@/test/render'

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

/** Corte de ontem com o Léo na Navalha, concluído. */
const yesterday: MyAppointment = {
  id: '5a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
  role: 'client',
  barbershop: { id: '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11', name: 'Navalha' },
  service: { id: '2d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a', name: 'Corte' },
  barber: { membershipId: '3e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b', name: 'Léo' },
  clientName: 'Zé',
  startsAt: '2026-11-30T13:00:00.000Z',
  endsAt: '2026-11-30T13:30:00.000Z',
  priceCents: 5000,
  durationMinutes: 30,
  paymentMethod: 'on_site',
  status: 'completed',
  proposal: null,
  review: null,
}

/** API da Agenda com estado: avaliar grava a nota no agendamento. */
function api(initial: Review | null = null) {
  let review = initial
  const requested: string[] = []
  const posted: unknown[] = []
  server.use(
    http.get('*/api/me', () => HttpResponse.json(ze)),
    http.get('*/api/me/appointments', ({ request }) => {
      const search = new URL(request.url).search
      requested.push(search)
      const past = new URL(request.url).searchParams.get('quando') === 'anteriores'
      return HttpResponse.json({ appointments: past ? [{ ...yesterday, review }] : [] })
    }),
    http.post(`*/api/appointments/${yesterday.id}/review`, async ({ request }) => {
      const body = (await request.json()) as Review
      posted.push(body)
      review = body
      return HttpResponse.json({ review: body }, { status: 201 })
    }),
  )
  return { requested, posted }
}

type Wrapper = Awaited<ReturnType<typeof renderRoute>>['wrapper']

const button = (wrapper: Wrapper, text: string) => {
  const found = wrapper.findAll('button').find((candidate) => candidate.text() === text)
  if (!found) throw new Error(`botão ${text} não encontrado`)
  return found
}

async function openPast() {
  const calls = api()
  const { wrapper } = await renderRoute('/agenda?como=cliente')
  await waitUntil(() => wrapper.findAll('button').some((candidate) => candidate.text() === 'Anteriores'))
  await button(wrapper, 'Anteriores').trigger('click')
  await waitUntil(() => wrapper.find('article').exists())
  return { wrapper, ...calls }
}

describe('Agenda: anteriores (R12; decisão de 04/12)', () => {
  it('"Anteriores" busca os agendamentos de antes de hoje, também em "Meus agendamentos"', async () => {
    const { wrapper, requested } = await openPast()

    expect(requested.at(-1)).toBe('?como=cliente&quando=anteriores')
    expect(wrapper.get('article').text()).toContain('Corte')
    expect(wrapper.get('article').text()).toContain('Concluído')
  })
})

describe('avaliação do atendimento (R19)', () => {
  it('CA13: o cliente avalia o concluído com nota 4 e comentário; depois vê a nota', async () => {
    const { wrapper, posted } = await openPast()

    await button(wrapper, 'Avaliar').trigger('click')
    await settle()
    await wrapper.get('input[type="radio"][value="4"]').setValue(true)
    await wrapper.get('textarea').setValue('Corte caprichado.')
    await wrapper.get('form[aria-label="Avaliar atendimento"]').trigger('submit')
    await waitUntil(() => wrapper.text().includes('Sua nota: 4 de 5'))

    expect(posted).toEqual([{ rating: 4, comment: 'Corte caprichado.' }])
    expect(wrapper.findAll('button').some((candidate) => candidate.text() === 'Avaliar')).toBe(false)
  })

  it('sem escolher a nota, mostra o erro e não chama a API', async () => {
    const { wrapper, posted } = await openPast()

    await button(wrapper, 'Avaliar').trigger('click')
    await settle()
    await wrapper.get('form[aria-label="Avaliar atendimento"]').trigger('submit')
    await settle()

    expect(wrapper.text()).toContain('Escolha uma nota de 1 a 5.')
    expect(posted).toEqual([])
  })

  it('atendimento já avaliado mostra a nota e o comentário, sem "Avaliar"', async () => {
    api({ rating: 5, comment: 'Voltarei.' })
    const { wrapper } = await renderRoute('/agenda?como=cliente&quando=anteriores')
    await waitUntil(() => wrapper.find('article').exists())

    expect(wrapper.get('article').text()).toContain('Sua nota: 5 de 5')
    expect(wrapper.get('article').text()).toContain('Voltarei.')
    expect(wrapper.findAll('button').some((candidate) => candidate.text() === 'Avaliar')).toBe(false)
  })
})
