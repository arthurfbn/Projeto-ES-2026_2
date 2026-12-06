import type { Db } from '../../../shared/db/prisma'
import { fail, ok } from '../../../shared/result'
import type { AppointmentReader, AppointmentRepository } from '../app/ports'
import type { Period } from '../core/closure'
import { ACTIVE_STATUSES, COUNTED_STATUSES } from '../core/booking'
import type { BusyInterval } from '../core/slots'

/** A constraint EXCLUDE (23P01) chega embrulhada pelo driver; o nome dela basta para reconhecer. */
const isOverlapViolation = (error: unknown) => {
  const text = error instanceof Error ? `${error.message} ${JSON.stringify(error)}` : String(error)
  return text.includes('appointments_no_overlap') || text.includes('23P01')
}

/**
 * Duas gravações sobrepostas ao mesmo tempo: com EXCLUDE, o Postgres pode abortar uma delas por
 * deadlock (40P01; P2034 no Prisma) em vez de acusar a sobreposição. Tentar de novo resolve: a
 * nova tentativa já vê a outra gravação e cai na constraint.
 */
const isWriteConflict = (error: unknown) => {
  const text = error instanceof Error ? `${error.message} ${JSON.stringify(error)}` : String(error)
  return text.includes('P2034') || text.includes('40P01') || text.includes('deadlock')
}

const CREATE_ATTEMPTS = 2

/** Violação de UNIQUE (P2002 no Prisma, 23505 no Postgres). */
const isUniqueViolation = (error: unknown) => {
  const text = error instanceof Error ? `${error.message} ${JSON.stringify(error)}` : String(error)
  return text.includes('P2002') || text.includes('23505')
}

const recordFields = {
  id: true,
  barbershopId: true,
  clientUserId: true,
  barberUserId: true,
  membershipId: true,
  serviceId: true,
  startsAt: true,
  endsAt: true,
  priceCents: true,
  durationMinutes: true,
  paymentMethod: true,
  status: true,
} as const

const proposalFields = { proposedStartsAt: true, proposedEndsAt: true } as const

/** Proposta de remarcação pendente (spec 004, R15), se houver. */
const toProposal = (row: { proposedStartsAt: Date | null; proposedEndsAt: Date | null }): Period | null =>
  row.proposedStartsAt && row.proposedEndsAt ? { startsAt: row.proposedStartsAt, endsAt: row.proposedEndsAt } : null

const withProposal = <T extends { proposedStartsAt: Date | null; proposedEndsAt: Date | null }>({ proposedStartsAt, proposedEndsAt, ...row }: T) => ({
  ...row,
  proposal: toProposal({ proposedStartsAt, proposedEndsAt }),
})

/** Gravação que pode bater na constraint de sobreposição: vira SLOT_NOT_AVAILABLE. */
async function guarded(write: () => Promise<boolean>) {
  try {
    return (await write()) ? ok(true as const) : fail('INVALID_STATUS' as const)
  } catch (error) {
    if (isOverlapViolation(error) || isWriteConflict(error)) return fail('SLOT_NOT_AVAILABLE' as const)
    throw error
  }
}

/** Agendamentos (R4, R5, R8–R12, R15): horários livres, criação e Agenda. */
export function createPrismaAppointmentRepository(db: Db): AppointmentReader & AppointmentRepository {
  return {
    async busyByBarber({ userIds, from, to, ignoreAppointmentId }) {
      const touches = { lt: to }
      const rows = await db.appointment.findMany({
        where: {
          barberUserId: { in: userIds },
          status: { in: [...ACTIVE_STATUSES] },
          ...(ignoreAppointmentId ? { id: { not: ignoreAppointmentId } } : {}),
          // O horário atual ou o proposto (reservado enquanto a proposta está pendente, R15).
          OR: [
            { startsAt: touches, endsAt: { gt: from } },
            { proposedStartsAt: touches, proposedEndsAt: { gt: from } },
          ],
        },
        select: { barberUserId: true, startsAt: true, endsAt: true, ...proposalFields },
      })
      const busy = new Map<string, BusyInterval[]>()
      for (const row of rows) {
        const proposal = toProposal(row)
        const intervals = [{ startsAt: row.startsAt, endsAt: row.endsAt }, ...(proposal ? [proposal] : [])]
        busy.set(row.barberUserId, [...(busy.get(row.barberUserId) ?? []), ...intervals])
      }
      return busy
    },

    async countsOnDay({ barbershopId, from, to }) {
      const rows = await db.appointment.groupBy({
        by: ['membershipId'],
        where: { barbershopId, status: { in: [...COUNTED_STATUSES] }, startsAt: { gte: from, lt: to } },
        _count: { _all: true },
      })
      return new Map(rows.map((row) => [row.membershipId, row._count._all]))
    },

    async listForUser({ userId, from }) {
      const rows = await db.appointment.findMany({
        where: { startsAt: { gte: from }, OR: [{ clientUserId: userId }, { barberUserId: userId }] },
        select: { ...recordFields, ...proposalFields },
        orderBy: { startsAt: 'asc' },
      })
      return rows.map(withProposal)
    },

    async listPastForUser({ userId, before, limit }) {
      const rows = await db.appointment.findMany({
        where: { startsAt: { lt: before }, OR: [{ clientUserId: userId }, { barberUserId: userId }] },
        select: { ...recordFields, ...proposalFields },
        orderBy: { startsAt: 'desc' },
        take: limit,
      })
      return rows.map(withProposal)
    },

    async createReview({ appointmentId, barbershopId, clientUserId, review }) {
      try {
        await db.review.create({ data: { appointmentId, barbershopId, clientUserId, ...review } })
        return ok(review)
      } catch (error) {
        // UNIQUE(appointment_id): a mesma avaliação enviada duas vezes (ou ao mesmo tempo) grava uma só.
        if (isUniqueViolation(error)) return fail('ALREADY_REVIEWED')
        throw error
      }
    },

    async reviewsFor(appointmentIds) {
      if (appointmentIds.length === 0) return new Map()
      const rows = await db.review.findMany({
        where: { appointmentId: { in: [...appointmentIds] } },
        select: { appointmentId: true, rating: true, comment: true },
      })
      return new Map(rows.map((row) => [row.appointmentId, { rating: row.rating, comment: row.comment }]))
    },

    async listForBarbershop({ barbershopId, from, to }) {
      const rows = await db.appointment.findMany({
        where: { barbershopId, startsAt: { gte: from, lt: to } },
        select: { ...recordFields, ...proposalFields },
        orderBy: { startsAt: 'asc' },
      })
      return rows.map(withProposal)
    },

    async recentBarbershopIds({ clientUserId, limit }) {
      const rows = await db.appointment.groupBy({
        by: ['barbershopId'],
        where: { clientUserId },
        _max: { createdAt: true },
        orderBy: { _max: { createdAt: 'desc' } },
        take: limit,
      })
      return rows.map((row) => row.barbershopId)
    },

    async findById(appointmentId) {
      const row = await db.appointment.findUnique({
        where: { id: appointmentId },
        select: { ...recordFields, ...proposalFields, createdAt: true, rescheduledAt: true },
      })
      if (!row) return null
      const { createdAt, rescheduledAt, ...record } = withProposal(row)
      // R3, R16: a antecedência da política conta da última remarcação.
      return { ...record, bookedAt: rescheduledAt ?? createdAt }
    },

    listActiveForBarber: ({ barberUserId, from, to }) =>
      db.appointment.findMany({
        where: { barberUserId, status: { in: ['pending', 'confirmed'] }, startsAt: { lt: to }, endsAt: { gt: from } },
        select: { id: true, barbershopId: true, startsAt: true, endsAt: true },
        orderBy: { startsAt: 'asc' },
      }),

    async listCancellableForBarber({ barberUserId, barbershopIds, from, to }) {
      const rows = await db.appointment.findMany({
        where: {
          barberUserId,
          barbershopId: { in: barbershopIds },
          status: { in: ['pending', 'confirmed'] },
          startsAt: { lt: to },
          endsAt: { gt: from },
        },
        select: { id: true },
        orderBy: { startsAt: 'asc' },
      })
      return rows.map((row) => row.id)
    },

    async cancel({ appointmentId, from, ...cancellation }) {
      const { count } = await db.appointment.updateMany({
        where: { id: appointmentId, status: from },
        data: { status: 'cancelled', ...cancellation },
      })
      return count > 0
    },

    async transition({ appointmentId, from, to }) {
      const { count } = await db.appointment.updateMany({ where: { id: appointmentId, status: from }, data: { status: to } })
      return count > 0
    },

    async complete({ appointmentId, barbershopId, payment }) {
      return db.$transaction(async (tx) => {
        const { count } = await tx.appointment.updateMany({
          where: { id: appointmentId, status: 'in_progress' },
          data: { status: 'completed' },
        })
        if (count === 0) return false
        if (payment) {
          await tx.payment.create({
            data: {
              barbershopId,
              appointmentId,
              provider: 'manual',
              onSiteMethod: payment.method,
              amountCents: payment.amountCents,
              tipCents: payment.tipCents,
              status: 'paid',
              paidAt: payment.paidAt,
              recordedByUserId: payment.recordedByUserId,
            },
          })
        }
        return true
      })
    },

    async clearExpiredProposals(now) {
      await db.appointment.updateMany({
        where: { proposedStartsAt: { not: null }, OR: [{ startsAt: { lte: now } }, { proposedStartsAt: { lte: now } }] },
        data: { proposedStartsAt: null, proposedEndsAt: null, proposedAt: null },
      })
    },

    async clearProposalsWithin({ barberUserId, barbershopIds, from, to }) {
      const { count } = await db.appointment.updateMany({
        where: { barberUserId, barbershopId: { in: barbershopIds }, proposedStartsAt: { lt: to }, proposedEndsAt: { gt: from } },
        data: { proposedStartsAt: null, proposedEndsAt: null, proposedAt: null },
      })
      return count
    },

    reschedule: ({ appointmentId, from, startsAt, endsAt, rescheduledAt }) =>
      guarded(async () => {
        const { count } = await db.appointment.updateMany({
          where: { id: appointmentId, status: from.status, startsAt: from.startsAt },
          data: {
            startsAt,
            endsAt,
            ...(rescheduledAt ? { rescheduledAt } : {}),
            proposedStartsAt: null,
            proposedEndsAt: null,
            proposedAt: null,
          },
        })
        return count > 0
      }),

    propose: ({ appointmentId, from, startsAt, endsAt, proposedAt }) =>
      guarded(async () => {
        const { count } = await db.appointment.updateMany({
          where: { id: appointmentId, status: from.status, startsAt: from.startsAt },
          data: { proposedStartsAt: startsAt, proposedEndsAt: endsAt, proposedAt },
        })
        return count > 0
      }),

    async clearProposal(appointmentId) {
      const { count } = await db.appointment.updateMany({
        where: { id: appointmentId, proposedStartsAt: { not: null } },
        data: { proposedStartsAt: null, proposedEndsAt: null, proposedAt: null },
      })
      return count > 0
    },

    async create({ bookedAt, ...appointment }) {
      for (let attempt = 1; ; attempt++) {
        try {
          const { id } = await db.appointment.create({ data: { ...appointment, createdAt: bookedAt }, select: { id: true } })
          return ok({ ...appointment, id, proposal: null })
        } catch (error) {
          if (isOverlapViolation(error)) return fail('SLOT_NOT_AVAILABLE')
          // Deadlock só acontece com outra gravação concorrente no mesmo horário: na última tentativa, o horário é do outro.
          if (isWriteConflict(error)) {
            if (attempt < CREATE_ATTEMPTS) continue
            return fail('SLOT_NOT_AVAILABLE')
          }
          throw error
        }
      }
    },
  }
}
