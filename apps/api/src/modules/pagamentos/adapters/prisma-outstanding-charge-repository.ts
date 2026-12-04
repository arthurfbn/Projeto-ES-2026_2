import type { Db } from '../../../shared/db/prisma'
import type { OutstandingChargeRepository } from '../app/ports'

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'

const chargeSelect = {
  id: true,
  barbershopId: true,
  appointmentId: true,
  clientUserId: true,
  amountCents: true,
  reason: true,
  status: true,
  createdAt: true,
} as const

/** Cobranças em aberto (spec 004, R7–R9). */
export function createPrismaOutstandingChargeRepository(db: Db): OutstandingChargeRepository {
  return {
    async open(input) {
      try {
        await db.outstandingCharge.create({ data: input })
      } catch (error) {
        // UNIQUE(appointment_id): o mesmo cancelamento ou não comparecimento acertado de novo.
        if (!isUniqueViolation(error)) throw error
      }
    },

    listOpenForClient: (clientUserId) =>
      db.outstandingCharge.findMany({
        where: { clientUserId, status: 'open' },
        select: chargeSelect,
        orderBy: { createdAt: 'desc' },
      }),

    async openTotalForClient(clientUserId) {
      const { _sum } = await db.outstandingCharge.aggregate({
        where: { clientUserId, status: 'open' },
        _sum: { amountCents: true },
      })
      return _sum.amountCents ?? 0
    },

    findById: (chargeId) => db.outstandingCharge.findUnique({ where: { id: chargeId }, select: chargeSelect }),

    listOpenForBarbershop: (barbershopId) =>
      db.outstandingCharge.findMany({
        where: { barbershopId, status: 'open' },
        select: chargeSelect,
        orderBy: { createdAt: 'desc' },
      }),

    async settle({ chargeId, settledAt }) {
      const { count } = await db.outstandingCharge.updateMany({
        where: { id: chargeId, status: 'open' },
        data: { status: 'settled', settledAt },
      })
      return count > 0
    },

    async settleOnSite({ charge, method, recordedByUserId, settledAt }) {
      return db.$transaction(async (tx) => {
        const { count } = await tx.outstandingCharge.updateMany({
          where: { id: charge.id, status: 'open' },
          data: { status: 'settled', settledAt },
        })
        if (count === 0) return false
        await tx.payment.create({
          data: {
            barbershopId: charge.barbershopId,
            appointmentId: charge.appointmentId,
            outstandingChargeId: charge.id,
            provider: 'manual',
            onSiteMethod: method,
            amountCents: charge.amountCents,
            tipCents: 0,
            status: 'paid',
            paidAt: settledAt,
            recordedByUserId,
          },
        })
        return true
      })
    },
  }
}
