import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { Clock } from '../../shared/clock'
import type { Db } from '../../shared/db/prisma'
import { createPrismaAppointmentRepository } from './adapters/prisma-appointment-repository'
import type {
  AgendaPorts,
  BarberNames,
  BookingCatalog,
  CommissionLedger,
  DebtCheck,
  NoShowSettlement,
  OnlineCheckout,
} from './app/ports'
import { registerAppointmentRoutes } from './http/appointment-routes'
import { registerAttendanceRoutes } from './http/attendance-routes'
import { registerReviewRoutes } from './http/review-routes'
import { registerScheduleRoutes } from './http/schedule-routes'
import { registerSlotRoutes } from './http/slot-routes'

/** API pública do módulo agenda (horários livres, agendamentos, Agenda e atendimento). */
export type {
  BookingCatalog,
  CommissionLedger,
  DebtCheck,
  NoShowSettlement,
  OnlineCheckout,
  ServiceOffer,
} from './app/ports'

/** Data, serviço e barbearia de cada agendamento, para as cobranças em aberto (spec 004, R7). */
export { createAppointmentSummaries } from './adapters/appointment-summaries'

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
  /** Do módulo pagamentos: cobrança em aberto do não comparecimento (spec 004, R7). */
  noShows?: NoShowSettlement
  /** Do módulo pagamentos: cobrança em aberto barra o agendamento (spec 004, R8). */
  debts?: DebtCheck
}

/** Sem o módulo pagamentos, ninguém tem cobrança em aberto. */
const noDebts: DebtCheck = {
  openChargesCentsOf: async () => 0,
  blocksFor: async () => ({ barbershop: false, barberUserIds: [] }),
}

/** Sem o módulo pagamentos, marcar não compareceu só muda o agendamento. */
const noNoShowSettlement: NoShowSettlement = { settle: async () => {} }

/** Sem provedor de pagamento configurado: o online responde "indisponível" (e o agendamento é cancelado). */
const paymentUnavailable: OnlineCheckout = { start: async () => ({ ok: false, error: 'PAYMENT_UNAVAILABLE' }) }

export function createAgendaModule(options: AgendaModuleOptions) {
  const ports: AgendaPorts = {
    catalog: options.catalog,
    appointments: createPrismaAppointmentRepository(options.db),
    users: options.users,
    checkout: options.checkout ?? paymentUnavailable,
    commissions: options.commissions,
    noShows: options.noShows ?? noNoShowSettlement,
    debts: options.debts ?? noDebts,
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
