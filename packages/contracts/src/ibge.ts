import { z } from 'zod'
import { createBarbershopRequestSchema, normalizePlaceName, type BrazilianState } from './barbershops'
import { MUNICIPALITIES_BY_STATE } from './ibge-municipios'

/**
 * UF e cidade oficiais do IBGE (spec 002, R4, R5; ADR-0021). Fica fora do `index.ts` de propósito:
 * a lista tem ~85 KB, então a API importa `@shavey/contracts/ibge` direto e a web carrega este
 * módulo só na tela de endereço (import dinâmico).
 */

/** Municípios da UF, em ordem alfabética. */
export function citiesOf(state: BrazilianState): readonly string[] {
  return MUNICIPALITIES_BY_STATE[state]
}

/** Nome oficial da cidade na UF, ou null se ela não pertence à UF. */
export function officialCity(state: BrazilianState, city: string): string | null {
  const wanted = normalizePlaceName(city)
  return citiesOf(state).find((name) => normalizePlaceName(name) === wanted) ?? null
}

export const cityNotInStateMessage = (state: BrazilianState) => `Escolha uma cidade de ${state} da lista.`

/** POST /barbershops na API: o contrato mais a cidade conferida com a UF, gravada com o nome oficial. */
export const createBarbershopWithOfficialCitySchema = createBarbershopRequestSchema.transform((input, ctx) => {
  const city = officialCity(input.state, input.city)
  if (city === null) {
    ctx.addIssue({ code: 'custom', path: ['city'], message: cityNotInStateMessage(input.state) })
    return z.NEVER
  }
  return { ...input, city }
})
