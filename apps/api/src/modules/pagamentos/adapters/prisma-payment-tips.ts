import type { Db } from '../../../shared/db/prisma'

/** R21: gorjeta paga em cada atendimento (soma dos pagamentos pagos; no local ou online, ADR-0023). */
export function createPrismaPaymentTips(db: Db) {
  return {
    async tipsByAppointment(appointmentIds: readonly string[]): Promise<Map<string, number>> {
      if (appointmentIds.length === 0) return new Map()
      const rows = await db.payment.groupBy({
        by: ['appointmentId'],
        where: { appointmentId: { in: [...appointmentIds] }, status: 'paid' },
        _sum: { tipCents: true },
      })
      return new Map(rows.map((row) => [row.appointmentId, row._sum.tipCents ?? 0]))
    },
  }
}
