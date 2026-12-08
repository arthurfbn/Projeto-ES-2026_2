import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { Clock } from '../../shared/clock'
import type { Db } from '../../shared/db/prisma'
import {
  createPrismaAvailabilityReader,
  createPrismaAvailabilityRepository,
} from './adapters/prisma-availability-repository'
import { createPrismaBarberServiceRepository } from './adapters/prisma-barber-service-repository'
import { createPrismaBarbershopRepository } from './adapters/prisma-barbershop-repository'
import { createPrismaMembershipRepository } from './adapters/prisma-membership-repository'
import { createPrismaServiceRepository } from './adapters/prisma-service-repository'
import { createPrismaInvitationRepository } from './adapters/prisma-invitation-repository'
import { createPrismaDiscoveryQuery } from './adapters/prisma-discovery-query'
import { registerDiscoveryRoutes } from './http/discovery-routes'
import type { AvailabilityReader, BarbershopPorts, GigPorts, UserDirectory } from './app/ports'
import { registerAvailabilityRoutes } from './http/availability-routes'
import { registerBarberServiceRoutes } from './http/barber-service-routes'
import { registerInvitationRoutes } from './http/invitation-routes'
import { registerMembershipRoutes } from './http/membership-routes'
import { registerOwnMembershipRoutes } from './http/own-membership-routes'
import { registerBarbershopRoutes } from './http/routes'
import { registerServiceRoutes } from './http/service-routes'

/**
 * API pública do módulo barbearias (barbearia, gerência, vínculos, turno, disponibilidade, serviços,
 * serviços do barbeiro e convites).
 */
export type { AvailabilityReader, GigPorts, UserDirectory } from './app/ports'

/**
 * O que o Início mostra de barbearias, para o /me do módulo identidade (R5; ADR-0022). Criado à
 * parte do módulo porque a identidade nasce antes dele (este módulo usa o `requireUser` dela).
 */
export { createPrismaBarbershopProfilesQuery as createBarbershopProfilesQuery } from './adapters/prisma-barbershop-profiles-query'

/** Serviço, barbeiros que o realizam e disponibilidade, para os horários livres do módulo agenda. */
export { createPrismaBookingCatalog as createBookingCatalog } from './adapters/prisma-booking-catalog'

/** Gerência, vínculos e serviços para o módulo comissões (spec 003, R18, R18a). */
export { createPrismaCommissionCatalog as createCommissionCatalog } from './adapters/prisma-commission-catalog'

export type BarbershopsModuleOptions = {
  db: Db
  clock: Clock
  /** preHandler do módulo identidade: garante `request.user`. */
  requireUser: preHandlerAsyncHookHandler
  /** Do módulo identidade: busca por e-mail (convites) e nomes por id (vínculos). */
  users: UserDirectory
  /** Disponibilidade em vigor para o R21. Padrão: a do banco; testes podem trocar por um leitor próprio. */
  availability?: AvailabilityReader
  /** Diária (ADR-0026): agenda, comissões e avisos. Sem ela, convite de diária responde "indisponível". */
  gig?: GigPorts
}

export function createBarbershopsModule(options: BarbershopsModuleOptions) {
  const ports: BarbershopPorts = {
    discovery: createPrismaDiscoveryQuery(options.db),
    barbershops: createPrismaBarbershopRepository(options.db),
    services: createPrismaServiceRepository(options.db),
    invitations: createPrismaInvitationRepository(options.db),
    memberships: createPrismaMembershipRepository(options.db),
    barberServices: createPrismaBarberServiceRepository(options.db),
    availability: options.availability ?? createPrismaAvailabilityReader(options.db, options.clock),
    availabilities: createPrismaAvailabilityRepository(options.db),
    users: options.users,
    gig: options.gig ?? null,
    clock: options.clock,
  }

  return {
    register(app: FastifyInstance) {
      registerBarbershopRoutes(app, ports, options.requireUser)
      registerDiscoveryRoutes(app, ports, options.requireUser)
      registerServiceRoutes(app, ports, options.requireUser)
      registerInvitationRoutes(app, ports, options.requireUser)
      registerMembershipRoutes(app, ports, options.requireUser)
      registerBarberServiceRoutes(app, ports, options.requireUser)
      registerOwnMembershipRoutes(app, ports, options.requireUser)
      registerAvailabilityRoutes(app, ports, options.requireUser)
    },
  }
}
