import { describe, expect, it } from 'vitest'
import { cancellationNotice } from './cancellation-notice'

const now = new Date('2026-12-09T10:00:00-03:00')
const hoursFromNow = (hours: number) => new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString()

describe('aviso da política de cancelamento antes de confirmar (spec 004, R2 e R4)', () => {
  it('agendando com 24h ou mais de antecedência, mostra as faixas', () => {
    const [policy] = cancellationNotice(hoursFromNow(24), now, 'on_site')

    expect(policy).toBe(
      'Cancelar é sem custo até 24h antes do horário. Depois, você recupera 75% até 12h antes, 50% até 6h antes e 25% até 1h antes; com 1h ou menos, nada.',
    )
  })

  it('agendando com menos de 24h de antecedência, é sem custo até 1h antes', () => {
    const [policy] = cancellationNotice(hoursFromNow(23.75), now, 'on_site')

    expect(policy).toBe('Cancelar é sem custo até 1h antes do horário; com 1h ou menos, nada.')
  })

  it('pagando no local, avisa que o não recuperado vira cobrança em aberto', () => {
    const [, consequence] = cancellationNotice(hoursFromNow(48), now, 'on_site')

    expect(consequence).toBe(
      'O que não for recuperado, ou o valor todo se você não comparecer, vira cobrança em aberto, e você não agenda em nenhuma barbearia até quitar.',
    )
  })

  it('pagando online, avisa que o reembolso devolve a parte recuperável e a gorjeta inteira', () => {
    const [, consequence] = cancellationNotice(hoursFromNow(48), now, 'online')

    expect(consequence).toBe(
      'O reembolso devolve a parte recuperável do serviço e a gorjeta inteira. Se você não comparecer, não há reembolso.',
    )
  })
})
