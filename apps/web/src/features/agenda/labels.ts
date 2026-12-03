import type { AppointmentStatus } from '@shavey/contracts'

/** Status do agendamento na tela (CONTEXT.md). */
export const statusLabel: Record<AppointmentStatus, string> = {
  pending: 'Aguardando pagamento',
  confirmed: 'Confirmado',
  in_progress: 'Em atendimento',
  completed: 'Concluído',
  cancelled: 'Cancelado',
  no_show: 'Não compareceu',
}

/** Agrupa por dia (rótulo já calculado), mantendo a ordem de chegada. */
export function groupByDay<T>(items: T[], dayOf: (item: T) => string): { day: string; items: T[] }[] {
  const groups: { day: string; items: T[] }[] = []
  for (const item of items) {
    const day = dayOf(item)
    const last = groups.at(-1)
    if (last?.day === day) last.items.push(item)
    else groups.push({ day, items: [item] })
  }
  return groups
}
