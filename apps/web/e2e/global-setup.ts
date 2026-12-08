import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { e2eDatabaseUrl } from './env'

/**
 * Banco do E2E (`shavey_e2e`) com as migrations, a seed da demo e os agendamentos do E2E. A senha
 * das contas vale só nesta rodada. O banco do `pnpm dev` não é tocado.
 */
export default function globalSetup() {
  process.env.E2E_PASSWORD ||= `e2e-${randomUUID()}`
  const env = { ...process.env, DATABASE_URL: e2eDatabaseUrl() }
  execSync('pnpm --filter @shavey/api exec prisma migrate deploy', { cwd: '../..', stdio: 'inherit', env })
  execSync('pnpm --filter @shavey/api db:seed:e2e', { cwd: '../..', stdio: 'inherit', env })
}
