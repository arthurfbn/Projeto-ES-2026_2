import type { Clock } from '../../../shared/clock'
import type { Db } from '../../../shared/db/prisma'

/**
 * O que o pagamento online faz no agendamento (ADR-0013): pago → confirmado; sessão expirada →
 * cancelado por expiração (o horário volta a ficar livre). Só a partir de pendente, então evento
 * repetido não muda nada. Implementa a porta `AppointmentPaymentState` do módulo pagamentos.
 * A expiração é um cancelamento pelo sistema (spec 004, R1, R2): registra quando e 100% recuperável.
 */
export function createPrismaAppointmentPaymentState(db: Db, clock: Clock) {
  return {
    async confirmPending(appointmentId: string) {
      const { count } = await db.appointment.updateMany({
        where: { id: appointmentId, status: 'pending' },
        data: { status: 'confirmed' },
      })
      return count > 0
    },
    async cancelPending(appointmentId: string) {
      const { count } = await db.appointment.updateMany({
        where: { id: appointmentId, status: 'pending' },
        data: { status: 'cancelled', cancelledAt: clock.now(), cancelledBy: 'system', refundablePercentage: 100 },
      })
      return count > 0
    },
  }
}
