import type { PaymentMethod } from '@shavey/contracts'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Política de cancelamento mostrada antes de confirmar o agendamento (spec 004, R2 e R4). É só a
 * descrição para o cliente: o percentual de verdade é calculado pela API no cancelamento
 * (`refundablePercentage`, no core da agenda). As faixas dependem da antecedência, que, para um
 * agendamento novo, é o tempo entre agora e o horário marcado; "≥ 24h" é inclusivo.
 */
export function cancellationNotice(startsAt: string, now: Date, paymentMethod: PaymentMethod): [string, string] {
  const leadMs = new Date(startsAt).getTime() - now.getTime()
  const policy =
    leadMs >= DAY_MS
      ? 'Cancelar é sem custo até 24h antes do horário. Depois, você recupera 75% até 12h antes, 50% até 6h antes e 25% até 1h antes; com 1h ou menos, nada.'
      : 'Cancelar é sem custo até 1h antes do horário; com 1h ou menos, nada.'
  const consequence =
    paymentMethod === 'online'
      ? 'O reembolso devolve a parte recuperável do serviço e a gorjeta inteira. Se você não comparecer, não há reembolso.'
      : 'O que não for recuperado, ou o valor todo se você não comparecer, vira cobrança em aberto, e você não agenda em nenhuma barbearia até quitar.'
  return [policy, consequence]
}
