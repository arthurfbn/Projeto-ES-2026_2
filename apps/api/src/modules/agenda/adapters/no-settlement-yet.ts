import type { CancellationSettlement } from '../app/ports'

/**
 * Até o módulo pagamentos acertar o dinheiro do cancelamento (#64: reembolso e cobrança em aberto),
 * cancelar só muda o agendamento. Substituído na composição quando a #64 entrar.
 */
export const noSettlementYet: CancellationSettlement = {
  async settle() {},
}
