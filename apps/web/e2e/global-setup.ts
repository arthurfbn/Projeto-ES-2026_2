import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

/** Banco local limpo com a seed da demo e os agendamentos do E2E. A senha das contas vale só nesta rodada. */
export default function globalSetup() {
  process.env.E2E_PASSWORD ||= `e2e-${randomUUID()}`
  execSync('pnpm --filter @shavey/api db:seed:e2e', { cwd: '../..', stdio: 'inherit', env: process.env })
}
