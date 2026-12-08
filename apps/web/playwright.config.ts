import { defineConfig, devices } from '@playwright/test'
import { E2E_API_PORT, E2E_WEB_PORT, e2eDatabaseUrl } from './e2e/env'

/**
 * E2E das jornadas principais (spec 004, R22) contra a web e a API locais, isoladas do `pnpm dev`:
 * banco próprio (`shavey_e2e`) e portas 3334 (API) e 5174 (web). O global-setup aplica as
 * migrations, APAGA esse banco e recria a seed da demo; o banco do dia a dia fica intacto.
 */
export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${E2E_WEB_PORT}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'celular', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    // Pronta pela porta (não pelo /health): na primeira rodada o banco do E2E só nasce no global-setup.
    {
      command: 'pnpm --filter @shavey/api dev',
      port: E2E_API_PORT,
      reuseExistingServer: true,
      cwd: '../..',
      env: { PORT: String(E2E_API_PORT), DATABASE_URL: e2eDatabaseUrl() },
    },
    {
      command: `pnpm --filter @shavey/web exec vite --port ${E2E_WEB_PORT} --strictPort`,
      url: `http://localhost:${E2E_WEB_PORT}`,
      reuseExistingServer: true,
      cwd: '../..',
      env: { API_URL: `http://localhost:${E2E_API_PORT}` },
    },
  ],
})
