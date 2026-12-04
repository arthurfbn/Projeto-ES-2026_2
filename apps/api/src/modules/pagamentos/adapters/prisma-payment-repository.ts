import type { Db } from '../../../shared/db/prisma'
import type { PaymentRepository } from '../app/ports'

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'

export function createPrismaPaymentRepository(db: Db): PaymentRepository {
  return {
    createPending: (input) =>
      db.payment.create({
        data: { ...input, status: 'pending', currency: 'brl' },
        select: { id: true },
      }),

    async attachSession({ paymentId, providerSessionId }) {
      await db.payment.update({ where: { id: paymentId }, data: { providerSessionId } })
    },

    async markFailed(paymentId) {
      await db.payment.updateMany({ where: { id: paymentId, status: 'pending' }, data: { status: 'failed' } })
    },

    findById: (paymentId) =>
      db.payment.findUnique({
        where: { id: paymentId },
        select: { id: true, appointmentId: true, status: true, outstandingChargeId: true },
      }),

    async markPaid({ paymentId, providerPaymentId, paidAt }) {
      await db.payment.updateMany({
        where: { id: paymentId, status: 'pending' },
        data: { status: 'paid', providerPaymentId, paidAt },
      })
    },

    async markExpired(paymentId) {
      await db.payment.updateMany({ where: { id: paymentId, status: 'pending' }, data: { status: 'expired' } })
    },

    onlinePaymentOf: (appointmentId) =>
      db.payment.findFirst({
        where: { appointmentId, provider: { not: 'manual' } },
        select: { id: true, status: true, tipCents: true, providerPaymentId: true, providerSessionId: true },
        orderBy: { createdAt: 'desc' },
      }),

    async claimRefund({ paymentId, refundedCents, refundedAt }) {
      const { count } = await db.payment.updateMany({
        where: { id: paymentId, status: 'paid' },
        data: { status: 'refunded', refundedCents, refundedAt },
      })
      return count > 0
    },

    async releaseRefund(paymentId) {
      await db.payment.updateMany({
        where: { id: paymentId, status: 'refunded' },
        data: { status: 'paid', refundedCents: null, refundedAt: null },
      })
    },

    async eventSeen({ provider, providerEventId }) {
      return (await db.paymentEvent.count({ where: { provider, providerEventId } })) > 0
    },

    async recordEvent(input) {
      try {
        await db.paymentEvent.create({ data: input })
      } catch (error) {
        // Mesma entrega processada em paralelo: o outro já registrou.
        if (!isUniqueViolation(error)) throw error
      }
    },
  }
}
