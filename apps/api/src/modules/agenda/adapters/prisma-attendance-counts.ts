import type { Db } from '../../../shared/db/prisma'
import { saoPauloDayBounds } from '../core/slots'

/**
 * R21: cancelamentos e não comparecimentos das barbearias pedidas, pelo início do agendamento no
 * período (dias de São Paulo, [fromDay, toDay)). Para o painel do gerente, no módulo comissões.
 */
export function createPrismaAttendanceCounts(db: Db) {
  return {
    async countsFor(input: { barbershopIds: readonly string[]; fromDay: string; toDay: string }) {
      if (input.barbershopIds.length === 0) return { cancelledCount: 0, noShowCount: 0 }
      const rows = await db.appointment.groupBy({
        by: ['status'],
        where: {
          barbershopId: { in: [...input.barbershopIds] },
          status: { in: ['cancelled', 'no_show'] },
          startsAt: { gte: saoPauloDayBounds(input.fromDay).from, lt: saoPauloDayBounds(input.toDay).from },
        },
        _count: { _all: true },
      })
      const count = (status: string) => rows.find((row) => row.status === status)?._count._all ?? 0
      return { cancelledCount: count('cancelled'), noShowCount: count('no_show') }
    },
  }
}
