import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type {
  AppointmentResponse,
  AppointmentStatus,
  BarbershopPageResponse,
  MeResponse,
  MyAppointment,
  SlotsResponse,
} from '@shavey/contracts'
import { goToExternal } from '@/lib/navigation'
import { renderRoute, settle, waitUntil } from '@/test/render'

// Sair do app (ir ao Checkout) é a fronteira externa: aqui só registramos para onde iria.
vi.mock('@/lib/navigation', () => ({ goToExternal: vi.fn() }))

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.mocked(goToExternal).mockClear()
})
afterAll(() => server.close())

const shopId = '0b6f6a52-6a8e-4f7e-9d43-2a3c1b0d9e11'
const serviceId = '2d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a'
const appointmentId = '5a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d'
const bia = { membershipId: '3e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b', name: 'Bia', priceCents: 4000, durationMinutes: 30 }
const checkoutUrl = 'https://checkout.stripe.test/pay/abc'

const me: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé', email: 'ze@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [],
}
const page: BarbershopPageResponse = {
  barbershop: {
    id: shopId,
    name: 'Navalha',
    cep: '01327000',
    street: 'Rua Treze de Maio',
    number: '500',
    complement: null,
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
  },
  services: [{ id: serviceId, name: 'Corte', barbers: [bia] }],
}
const slots: SlotsResponse = {
  date: '2026-11-30',
  slots: [{ startsAt: '2026-11-30T13:00:00.000Z', barber: bia }],
  fromPriceCents: 4000,
  pricesDiffer: false,
}

function bookingApi(requests: unknown[], respond?: () => Response) {
  server.use(
    http.get('*/api/me', () => HttpResponse.json(me)),
    http.get(`*/api/barbershops/${shopId}/page`, () => HttpResponse.json(page)),
    http.get(`*/api/barbershops/${shopId}/services/${serviceId}/slots`, () => HttpResponse.json(slots)),
    http.post(`*/api/barbershops/${shopId}/appointments`, async ({ request }) => {
      requests.push(await request.json())
      if (respond) return respond()
      const body: AppointmentResponse = {
        appointment: {
          id: appointmentId,
          barbershopId: shopId,
          serviceId,
          barber: { membershipId: bia.membershipId, name: 'Bia' },
          startsAt: '2026-11-30T13:00:00.000Z',
          endsAt: '2026-11-30T13:30:00.000Z',
          priceCents: 4000,
          durationMinutes: 30,
          paymentMethod: 'online',
          status: 'pending',
        },
        checkoutUrl,
      }
      return HttpResponse.json(body, { status: 201 })
    }),
  )
}

async function chooseTenOClock() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T08:00:00-03:00'))
  const { wrapper } = await renderRoute(`/barbearias/${shopId}/pagina`)
  await waitUntil(() => wrapper.text().includes('Agendar'))
  await wrapper.findAll('button').find((button) => button.text() === 'Agendar')?.trigger('click')
  await waitUntil(() => wrapper.find('ul[aria-label="Horários livres"]').exists())
  await wrapper.get('ul[aria-label="Horários livres"]').findAll('button').find((b) => b.text() === '10:00')?.trigger('click')
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof chooseTenOClock>>

async function chooseOnline(wrapper: Wrapper) {
  await wrapper.findAll('input[name="payment-method"]').find((radio) => radio.attributes('value') === 'online')?.setValue(true)
  await settle()
}

const input = (wrapper: Wrapper, label: string) => {
  const field = wrapper.findAll('label').find((l) => l.text() === label)
  if (!field) throw new Error(`campo ${label} não encontrado`)
  return wrapper.get<HTMLInputElement>(`#${field.attributes('for')}`)
}

describe('agendar pagando online (R10, R16)', () => {
  it('com gorjeta: envia online + gorjeta em centavos, mostra o total e vai ao Checkout', async () => {
    const requests: unknown[] = []
    bookingApi(requests)
    const wrapper = await chooseTenOClock()

    await chooseOnline(wrapper)
    await input(wrapper, 'Gorjeta (opcional, R$)').setValue('5,00')
    await settle()
    expect(wrapper.get('[data-testid="booking-total"]').text()).toMatch(/Total: R\$\s45,00/)

    await wrapper.findAll('button').find((b) => b.text() === 'Ir para o pagamento')?.trigger('click')
    await waitUntil(() => vi.mocked(goToExternal).mock.calls.length === 1)

    expect(requests).toEqual([
      { serviceId, startsAt: '2026-11-30T13:00:00.000Z', paymentMethod: 'online', tipCents: 500 },
    ])
    expect(goToExternal).toHaveBeenCalledWith(checkoutUrl)
  })

  it('gorjeta inválida trava o botão e não chama a API', async () => {
    const requests: unknown[] = []
    bookingApi(requests)
    const wrapper = await chooseTenOClock()

    await chooseOnline(wrapper)
    await input(wrapper, 'Gorjeta (opcional, R$)').setValue('abc')
    await settle()

    expect(wrapper.text()).toContain('Informe a gorjeta em reais, ex.: 5,00.')
    const button = wrapper.findAll('button').find((b) => b.text() === 'Ir para o pagamento')
    expect(button?.attributes('disabled')).toBeDefined()
    expect(requests).toEqual([])
  })

  it('pagamento online indisponível mostra o motivo e não sai do app', async () => {
    const message = 'O pagamento online não está disponível agora. Escolha pagar no local ou tente mais tarde.'
    bookingApi([], () => HttpResponse.json({ error: 'PAYMENT_UNAVAILABLE', message }, { status: 503 }))
    const wrapper = await chooseTenOClock()

    await chooseOnline(wrapper)
    await wrapper.findAll('button').find((b) => b.text() === 'Ir para o pagamento')?.trigger('click')

    await waitUntil(() => wrapper.text().includes(message))
    expect(goToExternal).not.toHaveBeenCalled()
  })
})

describe('volta do pagamento (R17: o webhook confirma)', () => {
  const mine = (status: AppointmentStatus): MyAppointment => ({
    id: appointmentId,
    barbershop: { id: shopId, name: 'Navalha' },
    service: { id: serviceId, name: 'Corte' },
    barber: { membershipId: bia.membershipId, name: 'Bia' },
    clientName: 'Zé',
    startsAt: '2026-11-30T13:00:00.000Z',
    endsAt: '2026-11-30T13:30:00.000Z',
    priceCents: 4000,
    durationMinutes: 30,
    paymentMethod: 'online',
    status,
    role: 'client',
    proposal: null,
    review: null,
  })

  it('mostra "processando" enquanto pendente e "confirmado" quando o webhook confirmar', async () => {
    let status: AppointmentStatus = 'pending'
    server.use(
      http.get('*/api/me', () => HttpResponse.json(me)),
      http.get('*/api/me/appointments', () => HttpResponse.json({ appointments: [mine(status)] })),
    )
    const { wrapper } = await renderRoute(`/pagamento/concluido?agendamento=${appointmentId}`)
    await waitUntil(() => wrapper.text().includes('Processando o pagamento'))

    status = 'confirmed'
    await waitUntil(() => wrapper.text().includes('Pagamento confirmado.'), 5000)
    expect(wrapper.text()).toContain('Corte na Navalha, 30/11/2026 às 10:00. Horário marcado.')
  })

  it('sessão expirada: informa que nada foi cobrado e o horário foi liberado', async () => {
    server.use(
      http.get('*/api/me', () => HttpResponse.json(me)),
      http.get('*/api/me/appointments', () => HttpResponse.json({ appointments: [mine('cancelled')] })),
    )
    const { wrapper } = await renderRoute(`/pagamento/concluido?agendamento=${appointmentId}`)

    await waitUntil(() => wrapper.text().includes('O pagamento não foi concluído.'))
    expect(wrapper.text()).toContain('nada foi cobrado')
  })
})
