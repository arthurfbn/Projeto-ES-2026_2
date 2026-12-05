import { fail, ok, type Result } from '../../../shared/result'

/**
 * Restrição por inadimplência (spec 004, R8; ADR-0012): cliente com cobrança em aberto (qualquer
 * valor) não agenda em nenhuma barbearia. Cai na hora da quitação.
 */
export function checkClientDebt(openChargesCents: number): Result<void, 'CLIENT_HAS_OPEN_CHARGES'> {
  return openChargesCents > 0 ? fail('CLIENT_HAS_OPEN_CHARGES') : ok(undefined)
}
