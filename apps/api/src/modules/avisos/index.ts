import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { Db } from '../../shared/db/prisma'
import { createPrismaNoticeRepository } from './adapters/prisma-notice-repository'
import { registerNoticeRoutes } from './http/notice-routes'

/**
 * Módulo avisos (spec 004, R5; ADR-0019): mensagens dentro do sistema com indicação de não lidos.
 * Outros módulos publicam pela porta `NoticePublisher` (criada aqui e injetada na composição).
 */
export type { NewNotice, NoticePublisher } from './app/ports'

export function createNoticePublisher(db: Db) {
  return createPrismaNoticeRepository(db)
}

export type NoticesModuleOptions = {
  db: Db
  /** preHandler do módulo identidade: garante `request.user`. */
  requireUser: preHandlerAsyncHookHandler
}

export function createNoticesModule(options: NoticesModuleOptions) {
  const notices = createPrismaNoticeRepository(options.db)
  return {
    register(app: FastifyInstance) {
      registerNoticeRoutes(app, notices, options.requireUser)
    },
  }
}
