import { describe, expect, it } from 'vitest'
import { completeAppointmentRequestSchema } from './attendance'

describe('completeAppointmentRequestSchema (R14)', () => {
  it('aceita forma e gorjeta, ou nada (pago online; ou o core avisa que falta a forma)', () => {
    expect(completeAppointmentRequestSchema.parse({ method: 'pix', tipCents: 500 })).toEqual({ method: 'pix', tipCents: 500 })
    expect(completeAppointmentRequestSchema.parse({})).toEqual({})
  })

  it.each([
    ['forma desconhecida', { method: 'cheque' }],
    ['gorjeta negativa', { method: 'cash', tipCents: -100 }],
    ['gorjeta fracionada', { method: 'cash', tipCents: 2.5 }],
    ['desconto no valor', { method: 'cash', amountCents: 4000 }],
  ])('recusa %s', (_caso, body) => {
    expect(completeAppointmentRequestSchema.safeParse(body).success).toBe(false)
  })
})
