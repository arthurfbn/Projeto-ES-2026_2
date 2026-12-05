import type { Db } from '../../../shared/db/prisma'
import type { OutstandingChargeRepository } from '../app/ports'

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'

/** Cobranças em aberto (spec 004, R7). */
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
        select: { id: true, barbershopId: true, appointmentId: true, amountCents: true, reason: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
  }
}
