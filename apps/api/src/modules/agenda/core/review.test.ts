import { describe, expect, it } from 'vitest'
import { COMMENT_MAX_LENGTH, planReview } from './review'

const ze = 'ze-user'
const completed = { status: 'completed' as const, clientUserId: ze }

describe('planReview (spec 004, R19)', () => {
  it('CA13: o cliente avalia o próprio agendamento concluído com nota 4 e comentário', () => {
    expect(planReview({ appointment: completed, userId: ze, rating: 4, comment: '  Corte caprichado.  ' })).toEqual({
      ok: true,
      value: { rating: 4, comment: 'Corte caprichado.' },
    })
  })

  it('comentário é opcional; em branco vira sem comentário', () => {
    expect(planReview({ appointment: completed, userId: ze, rating: 5, comment: null })).toEqual({
      ok: true,
      value: { rating: 5, comment: null },
    })
    expect(planReview({ appointment: completed, userId: ze, rating: 5, comment: '   ' })).toEqual({
      ok: true,
      value: { rating: 5, comment: null },
    })
  })

  it('CA13: agendamento de outro cliente é como se não existisse', () => {
    expect(planReview({ appointment: completed, userId: 'outro', rating: 4, comment: null })).toEqual({
      ok: false,
      error: 'APPOINTMENT_NOT_FOUND',
    })
  })

  it('CA13: agendamento que não foi concluído não é avaliado', () => {
    for (const status of ['pending', 'confirmed', 'in_progress', 'no_show', 'cancelled'] as const) {
      expect(planReview({ appointment: { status, clientUserId: ze }, userId: ze, rating: 4, comment: null })).toEqual({
        ok: false,
        error: 'NOT_COMPLETED',
      })
    }
  })

  it('nota inteira de 1 a 5', () => {
    for (const rating of [0, 6, 3.5, -1]) {
      expect(planReview({ appointment: completed, userId: ze, rating, comment: null })).toEqual({
        ok: false,
        error: 'INVALID_RATING',
      })
    }
    expect(planReview({ appointment: completed, userId: ze, rating: 1, comment: null }).ok).toBe(true)
  })

  it(`comentário até ${500} caracteres`, () => {
    expect(COMMENT_MAX_LENGTH).toBe(500)
    expect(planReview({ appointment: completed, userId: ze, rating: 4, comment: 'a'.repeat(500) }).ok).toBe(true)
    expect(planReview({ appointment: completed, userId: ze, rating: 4, comment: 'a'.repeat(501) })).toEqual({
      ok: false,
      error: 'INVALID_COMMENT',
    })
  })
})
