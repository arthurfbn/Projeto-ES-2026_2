import { describe, expect, it } from 'vitest'
import { reviewRequestSchema } from './reviews'

describe('reviewRequestSchema (R19)', () => {
  it('nota de 1 a 5 e comentário opcional (assume null)', () => {
    expect(reviewRequestSchema.parse({ rating: 4 })).toEqual({ rating: 4, comment: null })
    expect(reviewRequestSchema.parse({ rating: 5, comment: '  Ótimo  ' })).toEqual({ rating: 5, comment: 'Ótimo' })
  })

  it.each([
    ['nota zero', { rating: 0 }],
    ['nota seis', { rating: 6 }],
    ['nota fracionada', { rating: 3.5 }],
    ['comentário longo demais', { rating: 4, comment: 'a'.repeat(501) }],
    ['campo desconhecido', { rating: 4, hack: true }],
  ])('recusa %s', (_label, body) => {
    expect(reviewRequestSchema.safeParse(body).success).toBe(false)
  })
})
