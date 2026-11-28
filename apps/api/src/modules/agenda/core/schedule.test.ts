import { describe, expect, it } from 'vitest'
import { scheduleOf } from './schedule'

const ze = 'ze'
const appointment = (id: string, clientUserId: string, barberUserId: string, time: string) => ({
  id,
  clientUserId,
  barberUserId,
  startsAt: new Date(`2026-11-30T${time}:00-03:00`),
})

describe('scheduleOf (R12)', () => {
  it('CA9: mostra como cliente os que marcou e como atendendo os que atende, por horário', () => {
    const entries = scheduleOf(
      [appointment('corte-na-navalha', 'ana', ze, '15:00'), appointment('barba-na-capital', ze, 'bia', '10:00')],
      ze,
    )

    expect(entries.map(({ id, role }) => ({ id, role }))).toEqual([
      { id: 'barba-na-capital', role: 'client' },
      { id: 'corte-na-navalha', role: 'barber' },
    ])
  })

  it('deixa de fora o que não é do usuário', () => {
    expect(scheduleOf([appointment('outro', 'ana', 'bia', '10:00')], ze)).toEqual([])
  })

  it('filtra só os de cliente ("Meus agendamentos")', () => {
    const entries = scheduleOf(
      [appointment('atendendo', 'ana', ze, '09:00'), appointment('marcado', ze, 'bia', '10:00')],
      ze,
      'client',
    )

    expect(entries.map((entry) => entry.id)).toEqual(['marcado'])
  })
})
