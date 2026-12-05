import { defineConfig, devices } from '@playwright/test'

/**
 * E2E das jornadas principais (spec 004, R22) contra a web e a API locais e o Postgres local.
 * O global-setup APAGA o banco local e recria a seed da demo (pnpm --filter @shavey/api db:seed:e2e).
 * Sobe `pnpm dev` das duas apps se elas ainda não estiverem rodando.
 */
export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:5173',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'celular', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    { command: 'pnpm --filter @shavey/api dev', url: 'http://localhost:3333/health', reuseExistingServer: true, cwd: '../..' },
    { command: 'pnpm --filter @shavey/web dev', url: 'http://localhost:5173', reuseExistingServer: true, cwd: '../..' },
  ],
})
