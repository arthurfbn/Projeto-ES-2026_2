/**
 * Gera src/ibge-municipios.ts com as 27 UFs e os municípios de cada uma (só o nome), a partir da
 * API de localidades do IBGE (ADR-0021). Rodar só quando o IBGE criar ou renomear municípios:
 *   node packages/contracts/scripts/gerar-ibge.mjs
 */
import { writeFileSync } from 'node:fs'

const URL_IBGE = 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado'
const response = await fetch(URL_IBGE, { headers: { Accept: 'application/json' } })
if (!response.ok) throw new Error(`IBGE respondeu ${response.status}`)
const rows = await response.json()
if (!Array.isArray(rows) || rows.length < 5000) throw new Error('Resposta do IBGE fora do esperado')

const byState = new Map()
for (const row of rows) {
  const state = row['UF-sigla']
  const name = row['municipio-nome']
  if (typeof state !== 'string' || typeof name !== 'string') throw new Error('Linha do IBGE sem UF ou nome')
  if (!byState.has(state)) byState.set(state, new Set())
  byState.get(state).add(name.trim())
}
if (byState.size !== 27) throw new Error(`Esperava 27 UFs, vieram ${byState.size}`)

const collator = new Intl.Collator('pt-BR')
const lines = [...byState.keys()]
  .sort()
  .map((state) => `  ${state}: ${JSON.stringify([...byState.get(state)].sort(collator.compare))},`)
const today = new Date().toISOString().slice(0, 10)
const source = `// Gerado por scripts/gerar-ibge.mjs a partir da API de localidades do IBGE em ${today}. Não edite à mão.
import type { BrazilianState } from './barbershops'

export const MUNICIPALITIES_BY_STATE: Record<BrazilianState, readonly string[]> = {
${lines.join('\n')}
}
`
writeFileSync(new URL('../src/ibge-municipios.ts', import.meta.url), source)
console.log(`${rows.length} municípios em ${byState.size} UFs`)
