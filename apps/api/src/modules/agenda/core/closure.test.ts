import { describe, expect, it } from 'vitest'
import { closesOver, planClosure } from './closure'

const at = (time: string, date = '2026-12-07') => new Date(`${date}T${time}:00-03:00`)
const now = at('20:00', '2026-12-06')

describe('planClosure (R13)', () => {
  it('aceita um período futuro com início antes do fim', () => {
    expect(planClosure({ startsAt: at('13:00'), endsAt: at('18:00'), now })).toEqual({
      ok: true,
      value: { startsAt: at('13:00'), endsAt: at('18:00') },
    })
  })

  it('aceita fechar dias inteiros, inclusive um período que já começou', () => {
    expect(planClosure({ startsAt: at('19:00', '2026-12-06'), endsAt: at('00:00', '2026-12-09'), now }).ok).toBe(true)
  })

  it.each([
    ['fim antes do início', at('18:00'), at('13:00'), 'INVALID_PERIOD'],
    ['início igual ao fim', at('13:00'), at('13:00'), 'INVALID_PERIOD'],
    ['período que já terminou', at('10:00', '2026-12-06'), at('12:00', '2026-12-06'), 'PERIOD_IN_PAST'],
    ['fim exatamente agora', at('18:00', '2026-12-06'), now, 'PERIOD_IN_PAST'],
  ])('recusa %s', (_case, startsAt, endsAt, error) => {
    expect(planClosure({ startsAt, endsAt, now })).toEqual({ ok: false, error })
  })
})

describe('closesOver (R13)', () => {
  const closure = { startsAt: at('13:00'), endsAt: at('18:00') }

  it.each([
    ['dentro do período', '14:00', '14:30', true],
    ['que começa antes e termina dentro', '12:45', '13:15', true],
    ['que termina no início do período', '12:30', '13:00', false],
    ['que começa no fim do período', '18:00', '18:30', false],
  ])('agendamento %s: %s', (_case, start, end, expected) => {
    expect(closesOver(closure, { startsAt: at(start), endsAt: at(end) })).toBe(expected)
  })
})
