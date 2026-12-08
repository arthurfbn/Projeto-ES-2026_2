import type { Clock } from '../../../shared/clock'
import type { Activation } from '../core/activation'
import type { NewCatalogRule, RuleTerms } from '../core/catalog-rule'
import type { CommissionPlan, MonthToDate } from '../core/commission-entry'
import type { DashboardEntry } from '../core/dashboard'
import type { Acceptance } from '../core/proposal'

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
  /** R20: os vínculos de barbeiro do usuário, em todas as barbearias, com o nome delas. */
  membershipsOfUser(userId: string): Promise<Array<{ id: string; barbershopId: string; barbershopName: string }>>
  /** R18b: serviços que o barbeiro realiza no vínculo (a comparação é serviço a serviço). */
  servicesOfMembership(membershipId: string): Promise<string[]>
  /** R21: as barbearias que o usuário gerencia. */
  managedBarbershops(userId: string): Promise<Array<{ id: string; name: string }>>
  /** R21: os vínculos de barbeiro das barbearias pedidas (a equipe). */
  membershipsOfBarbershops(
    barbershopIds: readonly string[],
  ): Promise<Array<{ id: string; userId: string; barbershopId: string }>>
}

/** Do módulo agenda: cancelamentos e não comparecimentos no período (R21), por data do agendamento. */
export interface AttendanceCounts {
  countsFor(input: {
    barbershopIds: readonly string[]
    fromDay: string
    toDay: string
  }): Promise<{ cancelledCount: number; noShowCount: number }>
}

/** Do módulo agenda: nota (1–5) da avaliação de cada atendimento avaliado (R19, R20). */
export interface ReviewRatings {
  ratingsFor(appointmentIds: readonly string[]): Promise<Map<string, number>>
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

export type ActivationRecord = Activation & { membershipId: string; rule: RuleRecord; acceptance: Acceptance }

/** Do módulo avisos: comissão nova que favorece (vale direto) ou proposta a responder (R18b). */
export interface CommissionNotices {
  publish(
    notices: Array<{
      userId: string
      kind: 'commission_activated' | 'commission_proposed'
      message: string
      barbershopId: string
    }>,
  ): Promise<void>
}

/** Do módulo pagamentos: gorjeta paga em cada atendimento (R21; fora da base da comissão). */
export interface PaymentTips {
  tipsByAppointment(appointmentIds: readonly string[]): Promise<Map<string, number>>
}

/** Atendimento concluído e pago, do jeito que o lançamento precisa dele (R19). */
export type CompletedAppointment = {
  appointmentId: string
  barbershopId: string
  membershipId: string
  serviceId: string
  /** Dia do atendimento no calendário de São Paulo. */
  attendedOn: string
  /** Preço congelado, sem gorjeta. */
  baseCents: number
}

export type EntryRecord = {
  id: string
  appointmentId: string
  serviceId: string
  attendedOn: string
  baseCents: number
  commissionCents: number
  /** null = "sem regra" (R20). */
  rule: RuleRecord | null
}

export interface CommissionRepository {
  listRules(barbershopId: string): Promise<RuleRecord[]>
  findRule(input: { barbershopId: string; ruleId: string }): Promise<RuleRecord | null>
  /** Nomes das regras pelos ids, de qualquer barbearia (convite de diária). */
  ruleNames(ruleIds: readonly string[]): Promise<Map<string, string>>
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
    /** R18b: destes, a ativação nasce como proposta (pendente). */
    pendingMembershipIds?: readonly string[]
  }): Promise<ActivationRecord[]>
  /** R18b: ativação pelo id, de qualquer barbearia (quem chama confere o dono). */
  findActivationById(activationId: string): Promise<ActivationRecord | null>
  /** R18b: pendente → aceita ou recusada; false se já não estava pendente. */
  respond(input: { activationId: string; accept: boolean; respondedAt: Date }): Promise<boolean>
  /** R18c: propostas pendentes dos vínculos pedidos que começam em `fromDay` ou depois. */
  listOpenProposals(input: { membershipIds: readonly string[]; fromDay: string }): Promise<ActivationRecord[]>
  endActivation(input: { activationId: string; endsOn: string }): Promise<ActivationRecord>
  /**
   * R19: grava o lançamento do atendimento, uma vez só (repetir não muda nada). Numa transação que
   * serializa os lançamentos do barbeiro, lê o faturamento do mês antes deste atendimento e chama
   * `plan` com ele (a escalonada depende da ordem dos lançamentos).
   */
  recordEntry(input: CompletedAppointment & { plan: (monthToDate: MonthToDate) => CommissionPlan }): Promise<void>
  /** Lançamentos de um vínculo com o dia do atendimento em [fromDay, toDay), do mais recente ao mais antigo. */
  listEntries(input: { membershipId: string; fromDay: string; toDay: string }): Promise<EntryRecord[]>
  /** R20: lançamentos dos vínculos pedidos com o dia do atendimento em [fromDay, toDay). */
  dashboardEntries(input: { membershipIds: readonly string[]; fromDay: string; toDay: string }): Promise<DashboardEntry[]>
  /** R21: lançamentos das barbearias pedidas com o dia do atendimento em [fromDay, toDay). */
  barbershopEntries(input: { barbershopIds: readonly string[]; fromDay: string; toDay: string }): Promise<DashboardEntry[]>
}

export type CommissionPorts = {
  catalog: CommissionCatalog
  users: BarberNames
  commissions: CommissionRepository
  tips: PaymentTips
  ratings: ReviewRatings
  attendance: AttendanceCounts
  notices: CommissionNotices
  clock: Clock
}
