import { describe, expect, it } from 'vitest'
import { BRAZILIAN_STATES, asBrazilianState, normalizePlaceName } from './barbershops'
import { citiesOf, createBarbershopWithOfficialCitySchema, officialCity } from './ibge'

const shop = {
  name: 'Barbearia do Zé',
  cep: '01310-100',
  addressLine: 'Avenida Paulista',
  number: '1578',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
}

describe('lista do IBGE (spec 002, R4, R5; ADR-0021)', () => {
  it('tem as 27 UFs, cada uma com municípios', () => {
    for (const state of BRAZILIAN_STATES) expect(citiesOf(state).length).toBeGreaterThan(0)
    expect(citiesOf('SP')).toContain('Campinas')
    expect(citiesOf('DF')).toEqual(['Brasília'])
  })

  it('compara ignorando maiúsculas, acentos e espaços extras', () => {
    expect(normalizePlaceName('  São   PAULO ')).toBe('sao paulo')
  })

  it('aceita a sigla da UF como o contrato aceita', () => {
    expect(asBrazilianState(' sp ')).toBe('SP')
    expect(asBrazilianState('XX')).toBeNull()
  })

  it('devolve o nome oficial da cidade da UF, ou null se ela não pertence à UF', () => {
    expect(officialCity('SP', 'sao paulo')).toBe('São Paulo')
    expect(officialCity('SP', 'campinas ')).toBe('Campinas')
    expect(officialCity('RJ', 'Campinas')).toBeNull()
    expect(officialCity('SP', 'Sampa')).toBeNull()
  })
})

describe('createBarbershopWithOfficialCitySchema (R5)', () => {
  it('grava o nome oficial ("sao paulo" → "São Paulo")', () => {
    const parsed = createBarbershopWithOfficialCitySchema.parse({ ...shop, city: 'sao paulo' })
    expect(parsed.city).toBe('São Paulo')
  })

  it('CA6: cidade que não pertence à UF dá erro no campo cidade', () => {
    const result = createBarbershopWithOfficialCitySchema.safeParse({ ...shop, state: 'RJ', city: 'Campinas' })
    expect(result.success).toBe(false)
    expect(result.error?.issues).toEqual([expect.objectContaining({ path: ['city'], message: 'Escolha uma cidade de RJ da lista.' })])
  })
})
