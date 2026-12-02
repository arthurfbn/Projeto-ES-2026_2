import type { Clock } from '../../../shared/clock'
import type { Result } from '../../../shared/result'
import type { NewRule, RuleTerms } from '../core/commission-rule'

/**
 * O que o módulo comissões precisa saber da barbearia (vínculos, serviços e gerência). Implementada
 * pelo módulo barbearias (`createCommissionCatalog`): este módulo não lê as tabelas dele (ADR-0003).
 */
export interface CommissionCatalog {
  isManager(input: { barbershopId: string; userId: string }): Promise<boolean>
  /** O vínculo é desta barbearia? null se não for (ou não existir). */
  membershipIn(input: { barbershopId: string; membershipId: string }): Promise<{ userId: string } | null>
  /** Dono do vínculo, de qualquer barbearia (página do vínculo do barbeiro). */
  membershipOwner(membershipId: string): Promise<{ barbershopId: string; userId: string } | null>
  /** Nomes dos serviços desta barbearia; id de outra barbearia fica de fora. */
  serviceNames(input: { barbershopId: string; serviceIds: readonly string[] }): Promise<Map<string, string>>
}

export type RuleRecord = {
  id: string
  serviceId: string | null
  terms: RuleTerms
  validFrom: string
  validUntil: string | null
}

export interface CommissionRuleRepository {
  listByMembership(membershipId: string): Promise<RuleRecord[]>
  findById(input: { membershipId: string; ruleId: string }): Promise<RuleRecord | null>
  /** A violação do EXCLUDE (corrida entre dois cadastros) vira OVERLAPPING_RULE. */
  create(input: { barbershopId: string; membershipId: string; rule: NewRule }): Promise<Result<RuleRecord, 'OVERLAPPING_RULE'>>
  end(input: { ruleId: string; validUntil: string }): Promise<RuleRecord>
  delete(ruleId: string): Promise<void>
}

export type CommissionPorts = {
  catalog: CommissionCatalog
  rules: CommissionRuleRepository
  clock: Clock
}
