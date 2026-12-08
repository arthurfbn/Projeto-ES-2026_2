import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { Clock } from '../../shared/clock'
import type { Db } from '../../shared/db/prisma'
import { createPrismaCommissionRepository } from './adapters/prisma-commission-repository'
import { recordCommissionEntry } from './app/entries'
import { saoPauloDate } from './core/activation'
import type { CommissionNotices,
  BarberNames,
  CommissionCatalog,
  CommissionPorts,
  CompletedAppointment,
  AttendanceCounts,
  PaymentTips,
  ReviewRatings,
} from './app/ports'
import { registerCommissionRoutes } from './http/commission-routes'

/** API pública do módulo comissões (catálogo, ativações e lançamentos). */
export type { AttendanceCounts, CommissionCatalog, CompletedAppointment, PaymentTips, ReviewRatings } from './app/ports'
export { effectiveActivationAt, saoPauloDate, type Activation } from './core/activation'
export type { RuleTerms } from './core/catalog-rule'
export { percentageOf, tieredCommission, type Tier } from './core/tiered-commission'

/**
 * Para o convite de diária do módulo barbearias (ADR-0025, ADR-0026): a regra proposta (dias da
 * semana e nome) e a ativação só na data, no aceite.
 */
export function createGigCommissions(db: Db) {
  const commissions = createPrismaCommissionRepository(db)
  return {
    async findRule(input: { barbershopId: string; ruleId: string }) {
      const rule = await commissions.findRule(input)
      return rule ? { id: rule.id, weekdays: rule.weekdays } : null
    },
    ruleNames: (ruleIds: readonly string[]) => commissions.ruleNames(ruleIds),
    async activateForDay(input: { barbershopId: string; ruleId: string; membershipId: string; date: string }) {
      await commissions.activate({
        barbershopId: input.barbershopId,
        ruleId: input.ruleId,
        startsOn: input.date,
        endsOn: input.date,
        membershipIds: [input.membershipId],
      })
    },
  }
}

export type CommissionsModuleOptions = {
  db: Db
  clock: Clock
  /** preHandler do módulo identidade: garante `request.user`. */
  requireUser: preHandlerAsyncHookHandler
  /** Do módulo barbearias: gerência, vínculos e serviços. */
  catalog: CommissionCatalog
  /** Do módulo identidade: nomes dos barbeiros. */
  users: BarberNames
  /** Do módulo pagamentos: gorjeta de cada atendimento (R21). */
  tips: PaymentTips
  /** Do módulo agenda: nota das avaliações, para o painel (R20). */
  ratings: ReviewRatings
  /** Do módulo agenda: cancelamentos e não comparecimentos, para o painel do gerente (R21). */
  attendance: AttendanceCounts
  /** Do módulo avisos: comissão nova ou proposta ao barbeiro (R18b). Sem ele, ninguém é avisado. */
  notices?: CommissionNotices
}

/**
 * R19: para a agenda lançar a comissão ao concluir um atendimento pago (ADR-0003: a agenda não
 * conhece as tabelas de comissão, só esta função).
 */
export function createCommissionLedger(db: Db) {
  const commissions = createPrismaCommissionRepository(db)
  return {
    record: ({ startsAt, priceCents, ...appointment }: CompletedAppointmentInput) =>
      recordCommissionEntry(commissions, { ...appointment, attendedOn: saoPauloDate(startsAt), baseCents: priceCents }),
  }
}

/** O atendimento como a agenda o conhece: o dia é o do início em São Paulo; a base, o preço congelado. */
export type CompletedAppointmentInput = Omit<CompletedAppointment, 'attendedOn' | 'baseCents'> & {
  startsAt: Date
  priceCents: number
}

export function createCommissionsModule(options: CommissionsModuleOptions) {
  const ports: CommissionPorts = {
    catalog: options.catalog,
    users: options.users,
    commissions: createPrismaCommissionRepository(options.db),
    tips: options.tips,
    ratings: options.ratings,
    attendance: options.attendance,
    notices: options.notices ?? { publish: async () => {} },
    clock: options.clock,
  }

  return {
    register(app: FastifyInstance) {
      registerCommissionRoutes(app, ports, options.requireUser)
    },
  }
}
