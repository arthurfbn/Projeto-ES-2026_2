import { z } from 'zod'

/**
 * Busca de endereço pelo CEP no ViaCEP (público, sem chave), direto do navegador.
 * É só ajuda de preenchimento: a API valida o endereço do mesmo jeito (createBarbershopRequestSchema).
 */

export type CepAddress = { addressLine: string; neighborhood: string; city: string; state: string }
export type CepLookupResult = { kind: 'found'; address: CepAddress } | { kind: 'not_found' }

const VIACEP_URL = 'https://viacep.com.br/ws'
const DEFAULT_TIMEOUT_MS = 5000

// Resposta externa: validada antes de usar. O ViaCEP responde {"erro": "true"} (ou true) para CEP inexistente.
const notFoundSchema = z.object({ erro: z.union([z.literal(true), z.literal('true')]) })
const addressSchema = z.object({
  logradouro: z.string(),
  bairro: z.string(),
  localidade: z.string(),
  uf: z.string(),
})

type ViaCepOptions = { signal?: AbortSignal; timeoutMs?: number }

/** GET no ViaCEP com tempo limite e cancelamento. `bad_request` quando ele recusa o formato (400). */
async function getViaCep(path: string, options: ViaCepOptions): Promise<{ kind: 'bad_request' } | { kind: 'ok'; body: unknown }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  const abort = () => controller.abort()
  options.signal?.addEventListener('abort', abort)
  try {
    const response = await fetch(`${VIACEP_URL}/${path}/json/`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    if (response.status === 400) return { kind: 'bad_request' }
    if (!response.ok) throw new Error(`ViaCEP respondeu ${response.status}`)
    return { kind: 'ok', body: await response.json() }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', abort)
  }
}

/**
 * Endereço do CEP (8 dígitos). "Não encontrado" para CEP inexistente; rejeita em falha de rede,
 * tempo esgotado, cancelamento ou resposta fora do formato, e quem chama abre o preenchimento manual.
 */
export async function lookupCep(cep: string, options: ViaCepOptions = {}): Promise<CepLookupResult> {
  if (!/^\d{8}$/.test(cep)) throw new Error('CEP precisa de 8 dígitos')

  const result = await getViaCep(cep, options)
  if (result.kind === 'bad_request' || notFoundSchema.safeParse(result.body).success) return { kind: 'not_found' }
  const { logradouro, bairro, localidade, uf } = addressSchema.parse(result.body)
  return {
    kind: 'found',
    address: { addressLine: logradouro.trim(), neighborhood: bairro.trim(), city: localidade.trim(), state: uf.trim() },
  }
}

/** Logradouro sugerido pelo ViaCEP (spec 002, R9). `range` é a faixa de numeração, quando há. */
export type StreetSuggestion = { addressLine: string; neighborhood: string; range: string; cep: string }

const streetsSchema = z.array(
  z.object({ cep: z.string(), logradouro: z.string(), complemento: z.string(), bairro: z.string() }),
)

/**
 * Logradouros da cidade que contêm o texto (até 50, pelo ViaCEP). O ViaCEP exige 3+ letras em
 * cidade e logradouro. Rejeita em falha de rede, tempo esgotado, cancelamento ou formato inesperado.
 */
export async function searchStreets(
  place: { state: string; city: string; street: string },
  options: ViaCepOptions = {},
): Promise<StreetSuggestion[]> {
  const path = [place.state, place.city, place.street].map((part) => encodeURIComponent(part.trim())).join('/')
  const result = await getViaCep(path, options)
  if (result.kind === 'bad_request') return []
  return streetsSchema.parse(result.body).map((street) => ({
    addressLine: street.logradouro.trim(),
    neighborhood: street.bairro.trim(),
    range: street.complemento.trim(),
    cep: street.cep.replace(/\D/g, ''),
  }))
}
