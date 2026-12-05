import type { Db } from '../../../shared/db/prisma'
import type { BookingCatalog } from '../app/ports'

/**
 * Spec 004, R7: data, serviço e barbearia de agendamentos, para o módulo pagamentos mostrar as
 * cobranças em aberto. Os nomes vêm do módulo barbearias, pela porta que a agenda já usa.
 */
export function createAppointmentSummaries(options: { db: Db; catalog: Pick<BookingCatalog, 'labels'> }) {
  return {
    async summaries(appointmentIds: readonly string[]) {
      if (appointmentIds.length === 0) {
        return new Map<string, { startsAt: Date; serviceName: string; barbershopName: string; barberUserId: string }>()
      }
      const rows = await options.db.appointment.findMany({
        where: { id: { in: [...appointmentIds] } },
        select: { id: true, startsAt: true, serviceId: true, barbershopId: true, barberUserId: true },
      })
      const labels = await options.catalog.labels({
        barbershopIds: [...new Set(rows.map((row) => row.barbershopId))],
        serviceIds: [...new Set(rows.map((row) => row.serviceId))],
      })
      return new Map(
        rows.map((row) => [
          row.id,
          {
            startsAt: row.startsAt,
            serviceName: labels.services.get(row.serviceId) ?? '',
            barbershopName: labels.barbershops.get(row.barbershopId) ?? '',
            barberUserId: row.barberUserId,
          },
        ]),
      )
    },
  }
}
