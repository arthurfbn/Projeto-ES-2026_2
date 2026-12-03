import type { FastifyInstance } from 'fastify'
import type { Clock } from '../../shared/clock'
import type { Db } from '../../shared/db/prisma'
import { createPrismaPaymentRepository } from './adapters/prisma-payment-repository'
import { startCheckout } from './app/checkout'
import type { AppointmentPaymentState, PaymentEventParser, PaymentGateway, PaymentPorts } from './app/ports'
import { registerWebhookRoutes } from './http/webhook-routes'

/** API pública do módulo pagamentos (pagamento online com o provedor; ADR-0007, ADR-0017). */
export type { AppointmentPaymentState, PaymentEventParser, PaymentGateway } from './app/ports'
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

export type PaymentsModuleOptions = {
  db: Db
  clock: Clock
  /** Parser do webhook por provedor; null = provedor não configurado (webhook responde 503). */
  parsers: { stripe: PaymentEventParser | null }
  /** Do módulo agenda: confirmar ou cancelar o agendamento pendente. */
  appointments: AppointmentPaymentState
}

export function createPaymentsModule(options: PaymentsModuleOptions) {
  const ports: PaymentPorts & { appointments: AppointmentPaymentState } = {
    payments: createPrismaPaymentRepository(options.db),
    clock: options.clock,
    appointments: options.appointments,
  }
  return {
    register: (app: FastifyInstance) => registerWebhookRoutes(app, ports, options.parsers),
  }
}
