import type { Db } from '../../../shared/db/prisma'
import { fail, ok } from '../../../shared/result'
import type { DisputeRepository } from '../app/ports'

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'

const disputeSelect = {
  id: true,
  barbershopId: true,
  chargeId: true,
  clientUserId: true,
  note: true,
  status: true,
  createdAt: true,
} as const

/** Contestações (spec 004, R12). */
export function createPrismaDisputeRepository(db: Db): DisputeRepository {
  return {
    async open(input) {
      try {
        return ok(await db.chargeDispute.create({ data: input, select: disputeSelect }))
      } catch (error) {
        // Índice único parcial: uma contestação aberta por cobrança.
        if (isUniqueViolation(error)) return fail('DISPUTE_ALREADY_OPEN')
        throw error
      }
    },

    findById: (disputeId) => db.chargeDispute.findUnique({ where: { id: disputeId }, select: disputeSelect }),

    listOpenForBarbershop: (barbershopId) =>
      db.chargeDispute.findMany({
        where: { barbershopId, status: 'open' },
        select: disputeSelect,
        orderBy: { createdAt: 'asc' },
      }),

    async latestForCharges(chargeIds) {
      if (chargeIds.length === 0) return new Map()
      const rows = await db.chargeDispute.findMany({
        where: { chargeId: { in: [...chargeIds] } },
        select: { id: true, chargeId: true, status: true },
        orderBy: { createdAt: 'desc' },
      })
      const latest = new Map<string, { id: string; status: 'open' | 'accepted' | 'rejected' }>()
      for (const row of rows) if (!latest.has(row.chargeId)) latest.set(row.chargeId, { id: row.id, status: row.status })
      return latest
    },

    async accept({ dispute, charge, method, decidedByUserId, decidedAt }) {
      try {
        return await db.$transaction(async (tx) => {
          const decided = await tx.chargeDispute.updateMany({
            where: { id: dispute.id, status: 'open' },
            data: { status: 'accepted', decidedByUserId, decidedAt },
          })
          const settled = await tx.outstandingCharge.updateMany({
            where: { id: charge.id, status: 'open' },
            data: { status: 'settled', settledAt: decidedAt },
          })
          // Decidida no meio do caminho, ou cobrança já quitada: desfaz tudo.
          if (decided.count === 0 || settled.count === 0) throw new DecisionConflict()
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
              paidAt: decidedAt,
              recordedByUserId: decidedByUserId,
            },
          })
          return true
        })
      } catch (error) {
        if (error instanceof DecisionConflict) return false
        throw error
      }
    },

    async reject({ disputeId, decidedByUserId, decidedAt }) {
      const { count } = await db.chargeDispute.updateMany({
        where: { id: disputeId, status: 'open' },
        data: { status: 'rejected', decidedByUserId, decidedAt },
      })
      return count > 0
    },
  }
}

class DecisionConflict extends Error {}
