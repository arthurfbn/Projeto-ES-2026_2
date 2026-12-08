export type NoticeKind =
  | 'appointment_cancelled'
  | 'reschedule_proposed'
  | 'gig_invitation'
  | 'commission_activated'
  | 'commission_proposed'

export type NewNotice = {
  userId: string
  kind: NoticeKind
  /** Texto já pronto para a tela, montado por quem publica. */
  message: string
  barbershopId?: string
  appointmentId?: string
}

export type NoticeRecord = {
  id: string
  kind: NoticeKind
  message: string
  barbershopId: string | null
  appointmentId: string | null
  readAt: Date | null
  createdAt: Date
}

/** Porta usada pelos outros módulos para avisar usuários (ex.: cancelamento aos gerentes, R5). */
export interface NoticePublisher {
  publish(notices: NewNotice[]): Promise<void>
}

export interface NoticeRepository extends NoticePublisher {
  /** Os mais recentes do usuário e o total de não lidos. */
  listForUser(userId: string, limit: number): Promise<{ notices: NoticeRecord[]; unreadCount: number }>
  /** Marca como lidos todos os não lidos do usuário. */
  markAllRead(userId: string, at: Date): Promise<void>
}
