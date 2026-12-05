import { describe, expect, it } from 'vitest'
import { barberDashboardQuerySchema } from './dashboard'

describe('barberDashboardQuerySchema (R20)', () => {
  it('período e barbearia opcionais', () => {
    expect(barberDashboardQuerySchema.parse({})).toEqual({})
    expect(barberDashboardQuerySchema.parse({ from: '2026-12-01', to: '2026-12-31' })).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    })
  })

  it.each([
    ['data inválida', { from: '2026-13-01' }],
    ['barbearia que não é id', { barbershopId: 'navalha' }],
    ['filtro desconhecido', { cliente: 'ze' }],
  ])('recusa %s', (_label, query) => {
    expect(barberDashboardQuerySchema.safeParse(query).success).toBe(false)
  })
})
