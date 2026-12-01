import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('barbeiro inicia e conclui o atendimento com Pix e gorjeta', async ({ page }) => {
  await signIn(page, 'joao.souza')
  await page.goto('/agenda')

  const card = page.locator('article').filter({ hasText: 'Ana Beatriz Costa' })
  await card.getByRole('button', { name: 'Iniciar' }).click()
  await card.getByRole('button', { name: 'Concluir' }).click()
  await card.getByLabel('Pix').check()
  await card.getByLabel('Gorjeta (opcional)').fill('5,00')
  await expect(card.getByTestId('completion-total')).toContainText('+ gorjeta R$')
  await card.getByRole('button', { name: 'Confirmar conclusão' }).click()

  await expect(card).toContainText('Concluído')
})
