import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { Clock } from '../../shared/clock'
import type { Db } from '../../shared/db/prisma'
import { noSettlementYet } from './adapters/no-settlement-yet'
import { createPrismaAppointmentRepository } from './adapters/prisma-appointment-repository'
import { createPrismaClosureRepository } from './adapters/prisma-closure-repository'
import type {
  AgendaPorts,
  BarberNames,
  BookingCatalog,
  CancellationSettlement,
  CommissionLedger,
  Notices,
  OnlineCheckout,
} from './app/ports'
import { registerAppointmentRoutes } from './http/appointment-routes'
import { registerAttendanceRoutes } from './http/attendance-routes'
import { registerCancellationRoutes } from './http/cancellation-routes'
import { registerClosureRoutes } from './http/closure-routes'
import { registerRescheduleRoutes } from './http/reschedule-routes'
import { registerScheduleRoutes } from './http/schedule-routes'
import { registerSlotRoutes } from './http/slot-routes'

/** API pública do módulo agenda (horários livres, agendamentos, Agenda, atendimento, cancelamento, fechamento de agenda e remarcação). */
export type { BookingCatalog, CancellationSettlement, CommissionLedger, OnlineCheckout, ServiceOffer } from './app/ports'

/** Pago → confirmado; sessão expirada → cancelado. Para o webhook do módulo pagamentos (ADR-0013). */
export { createPrismaAppointmentPaymentState as createAppointmentPaymentState } from './adapters/prisma-appointment-payment-state'

export type AgendaModuleOptions = {
  db: Db
  clock: Clock
  /** preHandler do módulo identidade: garante `request.user`. */
  requireUser: preHandlerAsyncHookHandler
  /** Do módulo barbearias: serviço, barbeiros que o realizam, disponibilidade e gerentes. */
  catalog: BookingCatalog
  /** Do módulo identidade: nomes dos barbeiros. */
  users: BarberNames
  /** Do módulo avisos: avisos aos gerentes nos cancelamentos (spec 004, R5). */
  notices: Notices
  /** Do módulo pagamentos (#64): reembolso ou cobrança em aberto. Padrão: não faz nada. */
  settlement?: CancellationSettlement
  /** Do módulo pagamentos: abrir o pagamento online. Sem ele, agendar online responde "indisponível". */
  checkout?: OnlineCheckout
  /** Do módulo comissões: lançar a comissão ao concluir (R19). */
  commissions: CommissionLedger
}

/** Sem provedor de pagamento configurado: o online responde "indisponível" (e o agendamento é cancelado). */
const paymentUnavailable: OnlineCheckout = { start: async () => ({ ok: false, error: 'PAYMENT_UNAVAILABLE' }) }

export function createAgendaModule(options: AgendaModuleOptions) {
  const ports: AgendaPorts = {
    catalog: options.catalog,
    appointments: createPrismaAppointmentRepository(options.db),
    closures: createPrismaClosureRepository(options.db),
    users: options.users,
    notices: options.notices,
    settlement: options.settlement ?? noSettlementYet,
    checkout: options.checkout ?? paymentUnavailable,
    commissions: options.commissions,
    clock: options.clock,
  }

  return {
    register(app: FastifyInstance) {
      registerSlotRoutes(app, ports, options.requireUser)
      registerAppointmentRoutes(app, ports, options.requireUser)
      registerScheduleRoutes(app, ports, options.requireUser)
      registerAttendanceRoutes(app, ports, options.requireUser)
      registerCancellationRoutes(app, ports, options.requireUser)
      registerClosureRoutes(app, ports, options.requireUser)
      registerRescheduleRoutes(app, ports, options.requireUser)
    },
  }
}
