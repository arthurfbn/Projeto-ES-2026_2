import { describe, expect, it } from 'vitest'
import { barbershopScheduleQuerySchema, myAppointmentsQuerySchema } from './schedule'

describe('consultas da agenda (R12, R15)', () => {
  it('"Meus agendamentos" filtra só os de cliente; sem filtro, vem tudo', () => {
    expect(myAppointmentsQuerySchema.parse({ como: 'cliente' })).toEqual({ como: 'cliente' })
    expect(myAppointmentsQuerySchema.parse({})).toEqual({})
    expect(myAppointmentsQuerySchema.safeParse({ como: 'gerente' }).success).toBe(false)
  })

  it('a agenda da barbearia pede um dia válido', () => {
    expect(barbershopScheduleQuerySchema.parse({ date: '2026-11-30' })).toEqual({ date: '2026-11-30' })
    expect(barbershopScheduleQuerySchema.safeParse({ date: '30/11' }).success).toBe(false)
    expect(barbershopScheduleQuerySchema.safeParse({}).success).toBe(false)
  })
})
