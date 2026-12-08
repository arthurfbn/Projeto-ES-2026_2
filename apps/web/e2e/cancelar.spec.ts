import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('cliente cancela em cima da hora e vê os 75% que ficam em aberto', async ({ page }) => {
  await signIn(page, 'cliente02')
  await page.goto('/agenda')

  const card = page.locator('article').filter({ hasText: 'Carlos Melo' })
  await card.getByRole('button', { name: 'Cancelar agendamento' }).click()
  await expect(card.getByTestId('cancellation-consequence')).toContainText('(75% do valor)')
  await card.getByRole('button', { name: 'Confirmar cancelamento' }).click()

  await expect(card).toContainText('Cancelado')
})
