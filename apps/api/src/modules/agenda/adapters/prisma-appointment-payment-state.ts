import type { Db } from '../../../shared/db/prisma'

/**
 * O que o pagamento online faz no agendamento (ADR-0013): pago → confirmado; sessão expirada →
 * cancelado por expiração (o horário volta a ficar livre). Só a partir de pendente, então evento
 * repetido não muda nada. Implementa a porta `AppointmentPaymentState` do módulo pagamentos.
 */
export function createPrismaAppointmentPaymentState(db: Db) {
  const transition = async (appointmentId: string, to: 'confirmed' | 'cancelled') => {
    const { count } = await db.appointment.updateMany({ where: { id: appointmentId, status: 'pending' }, data: { status: to } })
    return count > 0
  }
  return {
    confirmPending: (appointmentId: string) => transition(appointmentId, 'confirmed'),
    cancelPending: (appointmentId: string) => transition(appointmentId, 'cancelled'),
  }
}
