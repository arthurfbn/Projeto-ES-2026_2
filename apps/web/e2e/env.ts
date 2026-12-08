import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'

/**
 * O E2E roda isolado do `pnpm dev` do dia a dia: banco próprio (`shavey_e2e`, no mesmo Postgres
 * local) e API e web em outras portas. Assim ele apaga e recria os dados à vontade sem levar junto o
 * que alguém estava testando.
 */
export const E2E_API_PORT = 3334
export const E2E_WEB_PORT = 5174

/** `E2E_DATABASE_URL`, ou o `DATABASE_URL` local (apps/api/.env) com o banco trocado por `shavey_e2e`. */
export function e2eDatabaseUrl(): string {
  if (process.env.E2E_DATABASE_URL) return process.env.E2E_DATABASE_URL
  let local = process.env.DATABASE_URL
  try {
    local ??= parseEnv(readFileSync(resolve(process.cwd(), '../api/.env'), 'utf8')).DATABASE_URL
  } catch {
    // sem apps/api/.env: fica o padrão do docker compose
  }
  const url = new URL(local ?? 'postgresql://shavey:shavey@localhost:5432/shavey')
  url.pathname = '/shavey_e2e'
  return url.toString()
}
