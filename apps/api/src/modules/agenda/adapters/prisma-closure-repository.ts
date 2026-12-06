import type { Db } from '../../../shared/db/prisma'
import type { ClosureRepository } from '../app/ports'
import type { BusyInterval } from '../core/slots'

const closureFields = { id: true, barbershopId: true, startsAt: true, endsAt: true } as const

/** Fechamentos de agenda (spec 004, R13). */
export function createPrismaClosureRepository(db: Db): ClosureRepository {
  return {
    create: (closure) => db.scheduleClosure.create({ data: closure, select: closureFields }),

    listForBarber: ({ userId, now }) =>
      db.scheduleClosure.findMany({
        where: { userId, endsAt: { gt: now } },
        select: closureFields,
        orderBy: { startsAt: 'asc' },
      }),

    async remove({ closureId, userId }) {
      const { count } = await db.scheduleClosure.deleteMany({ where: { id: closureId, userId } })
      return count > 0
    },

    async busyByBarber({ userIds, barbershopId, from, to }) {
      const rows = await db.scheduleClosure.findMany({
        where: {
          userId: { in: userIds },
          OR: [{ barbershopId }, { barbershopId: null }],
          startsAt: { lt: to },
          endsAt: { gt: from },
        },
        select: { userId: true, startsAt: true, endsAt: true },
      })
      const busy = new Map<string, BusyInterval[]>()
      for (const { userId, startsAt, endsAt } of rows) busy.set(userId, [...(busy.get(userId) ?? []), { startsAt, endsAt }])
      return busy
    },
  }
}
