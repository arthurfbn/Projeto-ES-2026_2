import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('cliente busca a barbearia, agenda pagando no local e vê na Agenda', async ({ page }) => {
  await signIn(page, 'cliente03')

  await page.getByLabel('Barbearia, bairro ou cidade').fill('Navalha')
  await page.getByRole('button', { name: 'Buscar' }).click()
  await page.getByRole('link', { name: /Barbearia Navalha/ }).click()

  await page.getByRole('button', { name: 'Agendar' }).first().click()
  const panel = page.getByRole('region', { name: /^Agendar / })

  // Primeiro dia com horário livre (hoje pode já ter passado do expediente).
  const days = panel.getByRole('list', { name: 'Dias' }).getByRole('button')
  const slots = panel.getByRole('list', { name: 'Horários livres' }).getByRole('button')
  for (let i = 0; i < (await days.count()); i++) {
    await days.nth(i).click()
    await expect(panel.getByLabel('Carregando horários')).toHaveCount(0)
    if (await slots.count()) break
  }
  const time = (await slots.first().textContent())?.trim() ?? ''
  await slots.first().click()
  await panel.getByRole('button', { name: 'Confirmar agendamento' }).click()
  await expect(panel.getByRole('status')).toContainText('Horário marcado.')

  await page.goto('/agenda')
  await expect(page.locator('article').filter({ hasText: time }).first()).toBeVisible()
})
