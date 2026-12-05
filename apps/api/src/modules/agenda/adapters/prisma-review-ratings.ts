import type { Db } from '../../../shared/db/prisma'

/** R20: nota de cada atendimento avaliado, para o painel do módulo comissões (ADR-0003). */
export function createPrismaReviewRatings(db: Db) {
  return {
    async ratingsFor(appointmentIds: readonly string[]): Promise<Map<string, number>> {
      if (appointmentIds.length === 0) return new Map()
      const rows = await db.review.findMany({
        where: { appointmentId: { in: [...appointmentIds] } },
        select: { appointmentId: true, rating: true },
      })
      return new Map(rows.map((row) => [row.appointmentId, row.rating]))
    },
  }
}
