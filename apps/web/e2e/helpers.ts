import { expect, type Page } from '@playwright/test'

/** Entra com uma conta da seed da demo (`<login>@shavey.test`). */
export async function signIn(page: Page, login: string) {
  await page.goto('/entrar')
  await page.getByLabel('E-mail').fill(`${login}@shavey.test`)
  await page.getByRole('textbox', { name: 'Senha' }).fill(process.env.E2E_PASSWORD ?? '')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page).not.toHaveURL(/\/entrar/)
}
