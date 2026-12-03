import type { Clock } from '../../../shared/clock'
import type { Activation } from '../core/activation'
import type { NewCatalogRule, RuleTerms } from '../core/catalog-rule'

/**
 * O que o módulo comissões precisa saber da barbearia (gerência, vínculos e serviços). Implementada
 * pelo módulo barbearias (`createCommissionCatalog`): este módulo não lê as tabelas dele (ADR-0003).
 */
export interface CommissionCatalog {
  isManager(input: { barbershopId: string; userId: string }): Promise<boolean>
  /** Os vínculos desta barbearia entre os ids pedidos; id de outra barbearia fica de fora. */
  membershipsIn(input: {
    barbershopId: string
    membershipIds: readonly string[]
  }): Promise<Array<{ id: string; userId: string }>>
  /** Dono do vínculo, de qualquer barbearia (página do vínculo do barbeiro). */
  membershipOwner(membershipId: string): Promise<{ barbershopId: string; userId: string } | null>
  /** Nomes dos serviços desta barbearia; id de outra barbearia fica de fora. */
  serviceNames(input: { barbershopId: string; serviceIds: readonly string[] }): Promise<Map<string, string>>
}

/** Do módulo identidade: nome de cada barbeiro (resposta da ativação em lote). */
export interface BarberNames {
  findNamesByIds(ids: readonly string[]): Promise<Map<string, string>>
}

export type RuleRecord = {
  id: string
  name: string
  serviceId: string | null
  terms: RuleTerms
  durationDays: number | null
  /** #82: em ordem; vazio = todos os dias. */
  weekdays: number[]
}

export type ActivationRecord = Activation & { membershipId: string; rule: RuleRecord }

export interface CommissionRepository {
  listRules(barbershopId: string): Promise<RuleRecord[]>
  findRule(input: { barbershopId: string; ruleId: string }): Promise<RuleRecord | null>
  createRule(input: { barbershopId: string; rule: NewCatalogRule }): Promise<RuleRecord>
  /** Ativações de um vínculo, da mais recente para a mais antiga, com a regra do catálogo. */
  listActivations(membershipId: string): Promise<ActivationRecord[]>
  findActivation(input: { barbershopId: string; activationId: string }): Promise<ActivationRecord | null>
  /** Uma ativação por vínculo, numa transação (ativar para vários de uma vez). */
  activate(input: {
    barbershopId: string
    ruleId: string
    startsOn: string
    endsOn: string | null
    membershipIds: readonly string[]
  }): Promise<ActivationRecord[]>
  endActivation(input: { activationId: string; endsOn: string }): Promise<ActivationRecord>
}

export type CommissionPorts = {
  catalog: CommissionCatalog
  users: BarberNames
  commissions: CommissionRepository
  clock: Clock
}
