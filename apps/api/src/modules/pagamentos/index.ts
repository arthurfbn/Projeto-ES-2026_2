import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { Clock } from '../../shared/clock'
import type { Db } from '../../shared/db/prisma'
import { createPrismaClientBlockRepository } from './adapters/prisma-client-block-repository'
import { createPrismaDisputeRepository } from './adapters/prisma-dispute-repository'
import { createPrismaOutstandingChargeRepository } from './adapters/prisma-outstanding-charge-repository'
import { createPrismaPaymentRepository } from './adapters/prisma-payment-repository'
import { settleCancellation, settleNoShow, type SettlementPorts } from './app/settlement'
import { registerBlockRoutes } from './http/block-routes'
import { registerChargeRoutes } from './http/charge-routes'
import { registerDisputeRoutes } from './http/dispute-routes'
import { startCheckout } from './app/checkout'
import type {
  AppointmentPaymentState,
  AppointmentSummaries,
  ChargeCatalog,
  PaymentEventParser,
  PaymentGateway,
  PaymentPorts,
  UserNames,
} from './app/ports'
import { registerWebhookRoutes } from './http/webhook-routes'

/** API pública do módulo pagamentos (pagamento online com o provedor; ADR-0007, ADR-0017). */
export type {
  AppointmentPaymentState,
  AppointmentSummaries,
  ChargeCatalog,
  PaymentEventParser,
  PaymentGateway,
  UserNames,
} from './app/ports'
export { createStripeEventParser } from './adapters/stripe-event-parser'
export { createStripeGateway } from './adapters/stripe-gateway'
/** Gorjeta paga por atendimento, para os lançamentos de comissão (R21). */
export { createPrismaPaymentTips as createPaymentTips } from './adapters/prisma-payment-tips'

/**
 * Abrir o pagamento online de um agendamento, para o módulo agenda (porta `OnlineCheckout` dele).
 * Criado à parte do módulo porque a agenda é montada antes (o webhook usa a agenda).
 */
export function createOnlineCheckout(options: { db: Db; clock: Clock; gateway: PaymentGateway | null }) {
  const ports = { payments: createPrismaPaymentRepository(options.db), clock: options.clock, gateway: options.gateway }
  return {
    start: (input: Parameters<typeof startCheckout>[1]) => startCheckout(ports, input),
  }
}

function settlementPorts(options: { db: Db; clock: Clock; gateway: PaymentGateway | null }): SettlementPorts {
  return {
    payments: createPrismaPaymentRepository(options.db),
    charges: createPrismaOutstandingChargeRepository(options.db),
    gateway: options.gateway,
    clock: options.clock,
  }
}

/**
 * Spec 004, R6, R7: acerto do dinheiro de um cancelamento, para a porta `CancellationSettlement`
 * do módulo agenda (cancelamento, #62). Recebe o que a porta manda; usa a parte recuperável e a retida.
 */
export function createCancellationSettlement(options: { db: Db; clock: Clock; gateway: PaymentGateway | null }) {
  const ports = settlementPorts(options)
  return {
    settle: (input: {
      appointmentId: string
      barbershopId: string
      clientUserId: string
      refundableCents: number
      retainedCents: number
    }) => settleCancellation(ports, input),
  }
}

/**
 * Spec 004, R8, R10: quanto o cliente deve e os bloqueios dele na barbearia, para a porta
 * `DebtCheck` do agendamento (módulo agenda).
 */
export function createDebtCheck(db: Db) {
  const charges = createPrismaOutstandingChargeRepository(db)
  const blocks = createPrismaClientBlockRepository(db)
  return {
    openChargesCentsOf: (clientUserId: string) => charges.openTotalForClient(clientUserId),
    blocksFor: (input: { clientUserId: string; barbershopId: string }) => blocks.blocksFor(input),
  }
}

/** Spec 004, R7: cobrança do não comparecimento, para a porta `NoShowSettlement` do módulo agenda. */
export function createNoShowSettlement(options: { db: Db; clock: Clock; gateway: PaymentGateway | null }) {
  const ports = settlementPorts(options)
  return { settle: (input: Parameters<typeof settleNoShow>[1]) => settleNoShow(ports, input) }
}

export type PaymentsModuleOptions = {
  db: Db
  clock: Clock
  /** Parser do webhook por provedor; null = provedor não configurado (webhook responde 503). */
  parsers: { stripe: PaymentEventParser | null }
  /** Do módulo agenda: confirmar ou cancelar o agendamento pendente. */
  appointments: AppointmentPaymentState
  /** Do módulo agenda: data, serviço e barbearia das cobranças em aberto (R7). */
  summaries: AppointmentSummaries
  /** preHandler do módulo identidade: garante `request.user`. */
  requireUser: preHandlerAsyncHookHandler
  /** Do módulo barbearias: gerência da barbearia (quitação no local, R9). */
  catalog: ChargeCatalog
  /** Do módulo identidade: nome dos clientes nas cobranças da barbearia. */
  users: UserNames
  /** Provedor de pagamento (quitação online, R9); null = indisponível. */
  gateway: PaymentGateway | null
}

export function createPaymentsModule(options: PaymentsModuleOptions) {
  const payments = createPrismaPaymentRepository(options.db)
  const charges = createPrismaOutstandingChargeRepository(options.db)
  const disputes = createPrismaDisputeRepository(options.db)
  const ports: PaymentPorts & { appointments: AppointmentPaymentState } = {
    payments,
    charges,
    clock: options.clock,
    appointments: options.appointments,
  }
  return {
    async register(app: FastifyInstance) {
      await registerWebhookRoutes(app, ports, options.parsers)
      registerDisputeRoutes(
        app,
        {
          disputes,
          charges,
          appointments: options.summaries,
          catalog: options.catalog,
          users: options.users,
          clock: options.clock,
        },
        options.requireUser,
      )
      registerBlockRoutes(
        app,
        {
          blocks: createPrismaClientBlockRepository(options.db),
          charges,
          appointments: options.summaries,
          catalog: options.catalog,
          users: options.users,
        },
        options.requireUser,
      )
      registerChargeRoutes(
        app,
        {
          charges,
          disputes,
          payments,
          appointments: options.summaries,
          catalog: options.catalog,
          users: options.users,
          gateway: options.gateway,
          clock: options.clock,
        },
        options.requireUser,
      )
    },
  }
}
