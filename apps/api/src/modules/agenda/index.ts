import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { Clock } from '../../shared/clock'
import type { Db } from '../../shared/db/prisma'
import { createPrismaAppointmentRepository } from './adapters/prisma-appointment-repository'
import type { AgendaPorts, BarberNames, BookingCatalog, CommissionLedger, OnlineCheckout } from './app/ports'
import { registerAppointmentRoutes } from './http/appointment-routes'
import { registerAttendanceRoutes } from './http/attendance-routes'
import { registerReviewRoutes } from './http/review-routes'
import { registerScheduleRoutes } from './http/schedule-routes'
import { registerSlotRoutes } from './http/slot-routes'

/** API pública do módulo agenda (horários livres, agendamentos, Agenda e atendimento). */
export type { BookingCatalog, CommissionLedger, OnlineCheckout, ServiceOffer } from './app/ports'

/** Pago → confirmado; sessão expirada → cancelado. Para o webhook do módulo pagamentos (ADR-0013). */
export { createPrismaAppointmentPaymentState as createAppointmentPaymentState } from './adapters/prisma-appointment-payment-state'

/** Nota das avaliações por atendimento, para o painel do barbeiro (R20). */
export { createPrismaReviewRatings as createReviewRatings } from './adapters/prisma-review-ratings'

/** Cancelamentos e não comparecimentos no período, para o painel do gerente (R21). */
export { createPrismaAttendanceCounts as createAttendanceCounts } from './adapters/prisma-attendance-counts'

export type AgendaModuleOptions = {
  db: Db
  clock: Clock
  /** preHandler do módulo identidade: garante `request.user`. */
  requireUser: preHandlerAsyncHookHandler
  /** Do módulo barbearias: serviço, barbeiros que o realizam e disponibilidade. */
  catalog: BookingCatalog
  /** Do módulo identidade: nomes dos barbeiros. */
  users: BarberNames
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
    users: options.users,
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
      registerReviewRoutes(app, ports, options.requireUser)
    },
  }
}
