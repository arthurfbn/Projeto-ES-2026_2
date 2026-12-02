import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { Clock } from '../../shared/clock'
import type { Db } from '../../shared/db/prisma'
import { createPrismaCommissionRuleRepository } from './adapters/prisma-commission-rule-repository'
import type { CommissionCatalog, CommissionPorts } from './app/ports'
import { registerCommissionRuleRoutes } from './http/commission-rule-routes'

/** API pública do módulo comissões (regras de comissão do vínculo; lançamentos na #50). */
export type { CommissionCatalog } from './app/ports'
export { tieredCommission, percentageOf, type Tier } from './core/tiered-commission'

export type CommissionsModuleOptions = {
  db: Db
  clock: Clock
  /** preHandler do módulo identidade: garante `request.user`. */
  requireUser: preHandlerAsyncHookHandler
  /** Do módulo barbearias: gerência, vínculos e serviços. */
  catalog: CommissionCatalog
}

export function createCommissionsModule(options: CommissionsModuleOptions) {
  const ports: CommissionPorts = {
    catalog: options.catalog,
    rules: createPrismaCommissionRuleRepository(options.db),
    clock: options.clock,
  }

  return {
    register(app: FastifyInstance) {
      registerCommissionRuleRoutes(app, ports, options.requireUser)
    },
  }
}
