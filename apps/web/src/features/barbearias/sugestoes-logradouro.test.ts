import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { MeResponse } from '@shavey/contracts'
import { renderRoute, settle, waitUntil } from '@/test/render'

const ze: MeResponse = {
  user: { id: '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f', name: 'Zé Navalha', email: 'ze@exemplo.com', phone: '11987654321' },
  managedBarbershops: [],
  memberships: [],
}

const server = setupServer(http.get('*/api/me', () => HttpResponse.json(ze)))
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  document.body.innerHTML = ''
})
afterAll(() => server.close())

const streetsUrl = 'https://viacep.com.br/ws/:state/:city/:street/json/'
const cepUrl = 'https://viacep.com.br/ws/:cep/json/'

const paulista = { cep: '01310-100', logradouro: 'Avenida Paulista', bairro: 'Bela Vista', localidade: 'São Paulo', uf: 'SP' }

const streetResults = [
  { ...paulista, complemento: 'de 612 a 1510 - lado par' },
  { ...paulista, cep: '01311-000', complemento: 'de 1047 a 1865 - lado ímpar' },
  { cep: '01310-000', logradouro: 'Rua Paulistânia', complemento: '', bairro: 'Sumarezinho', localidade: 'São Paulo', uf: 'SP' },
]

/** ViaCEP falso: sugestões de logradouro e busca pelo CEP; registra as buscas de logradouro. */
function viaCepApi() {
  const searched: string[] = []
  server.use(
    http.get(streetsUrl, ({ params }) => {
      searched.push([params.state, params.city, params.street].map((part) => decodeURIComponent(String(part))).join('/'))
      return HttpResponse.json(streetResults)
    }),
    http.get(cepUrl, () => HttpResponse.json(paulista)),
  )
  return searched
}

type Wrapper = Awaited<ReturnType<typeof renderRoute>>['wrapper']

function input(wrapper: Wrapper, label: string) {
  const field = wrapper.findAll('label').find((l) => l.text() === label)
  if (!field) throw new Error(`campo ${label} não encontrado`)
  return wrapper.get<HTMLInputElement>(`#${field.attributes('for')}`)
}

const value = (wrapper: Wrapper, label: string) => input(wrapper, label).element.value

function suggestions(wrapper: Wrapper) {
  const listbox = wrapper.get(`#${input(wrapper, 'Logradouro').attributes('aria-controls')}`)
  return listbox.findAll('[role="option"]')
}

async function fill(wrapper: Wrapper, values: Record<string, string>) {
  for (const [label, text] of Object.entries(values)) await input(wrapper, label).setValue(text)
}

/** Passa da pausa de digitação (300 ms) e deixa as respostas chegarem. */
async function afterPause() {
  await new Promise((resolve) => setTimeout(resolve, 400))
  await settle()
}

describe('sugestões de logradouro pelo ViaCEP (spec 002, R9)', () => {
  it('CA9: escolher a sugestão preenche logradouro, CEP e bairro', async () => {
    const searched = viaCepApi()
    const { wrapper } = await renderRoute('/barbearias/nova')

    await fill(wrapper, { UF: 'SP', Cidade: 'São Paulo', Logradouro: 'Paulis' })
    await waitUntil(() => suggestions(wrapper).length === 3)

    expect(searched).toEqual(['SP/São Paulo/Paulis'])
    // Logradouro longo aparece uma vez por faixa de numeração.
    expect(suggestions(wrapper).map((option) => option.text())).toEqual([
      'Avenida Paulista · Bela Vista · de 612 a 1510 - lado par · 01310-100',
      'Avenida Paulista · Bela Vista · de 1047 a 1865 - lado ímpar · 01311-000',
      'Rua Paulistânia · Sumarezinho · 01310-000',
    ])

    await suggestions(wrapper)[0]!.trigger('click')
    await settle()

    expect(value(wrapper, 'Logradouro')).toBe('Avenida Paulista')
    expect(value(wrapper, 'CEP')).toBe('01310-100')
    expect(value(wrapper, 'Bairro')).toBe('Bela Vista')
    expect(searched).toHaveLength(1)
  })

  it('CA9: o CEP da sugestão sobrepõe o que havia', async () => {
    viaCepApi()
    server.use(http.get(cepUrl, () => HttpResponse.error()))
    const { wrapper } = await renderRoute('/barbearias/nova')

    await fill(wrapper, { CEP: '04538133', UF: 'SP', Cidade: 'São Paulo', Logradouro: 'Paulis' })
    await waitUntil(() => suggestions(wrapper).length === 3)
    await suggestions(wrapper)[1]!.trigger('click')
    await settle()

    expect(value(wrapper, 'CEP')).toBe('01311-000')
    expect(value(wrapper, 'Logradouro')).toBe('Avenida Paulista')
  })

  it('CA9: sem escolher, o logradouro fica como digitado e bairro e CEP não mudam', async () => {
    viaCepApi()
    const { wrapper } = await renderRoute('/barbearias/nova')

    await fill(wrapper, { UF: 'SP', Cidade: 'São Paulo', Logradouro: 'Paulis' })
    await waitUntil(() => suggestions(wrapper).length === 3)
    await input(wrapper, 'Logradouro').setValue('Paulista Nova')
    await input(wrapper, 'Logradouro').trigger('blur')
    // Inclusive depois da busca pelo texto novo.
    await afterPause()

    expect(value(wrapper, 'Logradouro')).toBe('Paulista Nova')
    expect(value(wrapper, 'Bairro')).toBe('')
    expect(value(wrapper, 'CEP')).toBe('')
  })

  it('só busca com UF e cidade escolhidas e 3 ou mais letras', async () => {
    const searched = viaCepApi()
    const { wrapper } = await renderRoute('/barbearias/nova')

    await fill(wrapper, { Logradouro: 'Paulis' })
    await fill(wrapper, { UF: 'SP' })
    await fill(wrapper, { Logradouro: 'Pa', Cidade: 'São Paulo' })
    await afterPause()
    expect(searched).toEqual([])

    await fill(wrapper, { Logradouro: 'Pau' })
    await waitUntil(() => searched.length === 1)
    expect(searched).toEqual(['SP/São Paulo/Pau'])
  })

  it('espera a pausa na digitação: uma busca para várias teclas', async () => {
    const searched = viaCepApi()
    const { wrapper } = await renderRoute('/barbearias/nova')

    await fill(wrapper, { UF: 'SP', Cidade: 'São Paulo' })
    for (const typed of ['Pau', 'Paul', 'Pauli', 'Paulis']) await input(wrapper, 'Logradouro').setValue(typed)
    await waitUntil(() => suggestions(wrapper).length === 3)

    expect(searched).toEqual(['SP/São Paulo/Paulis'])
  })

  it('falha do ViaCEP só esconde as sugestões; o logradouro segue à mão', async () => {
    server.use(http.get(streetsUrl, () => HttpResponse.error()))
    const { wrapper } = await renderRoute('/barbearias/nova')

    await fill(wrapper, { UF: 'SP', Cidade: 'São Paulo', Logradouro: 'Paulis' })
    await afterPause()

    expect(suggestions(wrapper)).toHaveLength(0)
    expect(input(wrapper, 'Logradouro').attributes('aria-expanded')).toBe('false')
    expect(value(wrapper, 'Logradouro')).toBe('Paulis')
    expect(wrapper.text()).not.toContain('Não foi possível')
  })
})
