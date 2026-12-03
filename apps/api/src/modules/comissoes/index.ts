import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { Clock } from '../../shared/clock'
import type { Db } from '../../shared/db/prisma'
import { createPrismaCommissionRepository } from './adapters/prisma-commission-repository'
import type { BarberNames, CommissionCatalog, CommissionPorts } from './app/ports'
import { registerCommissionRoutes } from './http/commission-routes'

/** API pública do módulo comissões (catálogo e ativações; o lançamento vem na #50). */
export type { CommissionCatalog } from './app/ports'
export { effectiveActivationAt, saoPauloDate, type Activation } from './core/activation'
export type { RuleTerms } from './core/catalog-rule'
export { percentageOf, tieredCommission, type Tier } from './core/tiered-commission'

export type CommissionsModuleOptions = {
  db: Db
  clock: Clock
  /** preHandler do módulo identidade: garante `request.user`. */
  requireUser: preHandlerAsyncHookHandler
  /** Do módulo barbearias: gerência, vínculos e serviços. */
  catalog: CommissionCatalog
  /** Do módulo identidade: nomes dos barbeiros. */
  users: BarberNames
}

export function createCommissionsModule(options: CommissionsModuleOptions) {
  const ports: CommissionPorts = {
    catalog: options.catalog,
    users: options.users,
    commissions: createPrismaCommissionRepository(options.db),
    clock: options.clock,
  }

  return {
    register(app: FastifyInstance) {
      registerCommissionRoutes(app, ports, options.requireUser)
    },
  }
}
