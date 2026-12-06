import type { Clock } from '../../../shared/clock'
import type { ErrorReporter } from '../../../shared/observability/error-reporter'
import type { Result } from '../../../shared/result'
import type { OnSitePayment } from '../core/attendance'
import type { ClientBlocks } from '../core/blocks'
import type { CancellationActor, CancellationPlan } from '../core/cancellation'
import type { Period } from '../core/closure'
import type { AppointmentPlan, AppointmentStatus } from '../core/booking'
import type { NewReview } from '../core/review'
import type { AvailabilityWindow, BusyInterval } from '../core/slots'

/** Barbeiro que realiza o serviço na barbearia, com preço e duração que valem para ele. */
export type OfferedBarber = {
  membershipId: string
  userId: string
  isActive: boolean
  acceptsAppointments: boolean
  priceCents: number
  durationMinutes: number
  /** Disponibilidade dele nesta barbearia. */
  availability: AvailabilityWindow[]
}

export type ServiceOffer = { serviceIsActive: boolean; barbers: OfferedBarber[] }

/**
 * Implementada pelo módulo barbearias (dono de serviços, vínculos e disponibilidade), injetada na
 * composição: este módulo não lê as tabelas dele (ADR-0003).
 */
export interface BookingCatalog {
  /** null = o serviço não é desta barbearia. */
  serviceOffer(input: { barbershopId: string; serviceId: string }): Promise<ServiceOffer | null>
  /** Nomes para a Agenda (R12, R15). */
  labels(input: {
    barbershopIds: readonly string[]
    serviceIds: readonly string[]
  }): Promise<{ barbershops: Map<string, string>; services: Map<string, string> }>
  /** R15: o usuário é gerente da barbearia. */
  isManager(input: { barbershopId: string; userId: string }): Promise<boolean>
  /** Spec 004, R5: quem avisar de um cancelamento. */
  managerIds(barbershopId: string): Promise<string[]>
  /** Spec 004, R13: barbearias em que o usuário tem vínculo ativo de barbeiro. */
  activeBarbershopIds(userId: string): Promise<string[]>
}

/** Agendamentos ativos (R5) e do dia (R8), lidos da tabela `appointments`. */
export interface AppointmentReader {
  /** Agendamentos ativos de cada barbeiro (por userId), em qualquer barbearia, que tocam [from, to). */
  busyByBarber(input: {
    userIds: string[]
    from: Date
    to: Date
    /** Remarcação: o próprio agendamento não ocupa o horário para onde ele vai. */
    ignoreAppointmentId?: string
  }): Promise<Map<string, BusyInterval[]>>
  /** Agendamentos no dia naquela barbearia, por vínculo (R8). */
  countsOnDay(input: { barbershopId: string; from: Date; to: Date }): Promise<Map<string, number>>
}

export type NewAppointment = AppointmentPlan & {
  barbershopId: string
  clientUserId: string
  barberUserId: string
  serviceId: string
}

/** `proposal`: proposta de remarcação do barbeiro ainda pendente (spec 004, R15). */
export type AppointmentRecord = NewAppointment & { id: string; proposal: Period | null }

export interface AppointmentRepository {
  /** Traduz a constraint de sobreposição do banco (corrida entre dois clientes, CA8) em erro de domínio. */
  /** `bookedAt` (relógio da aplicação) vira o "agendado em" usado pela política de cancelamento. */
  create(appointment: NewAppointment & { bookedAt: Date }): Promise<Result<AppointmentRecord, 'SLOT_NOT_AVAILABLE'>>
  /** R12: os que o usuário marcou como cliente ou atende como barbeiro, com início a partir de `from`. */
  listForUser(input: { userId: string; from: Date }): Promise<AppointmentRecord[]>
  /** R19: os mesmos, com início antes de `before`, do mais recente ao mais antigo, até `limit`. */
  listPastForUser(input: { userId: string; before: Date; limit: number }): Promise<AppointmentRecord[]>
  /** R19: grava a avaliação; a segunda do mesmo agendamento cai no UNIQUE do banco. */
  createReview(input: {
    appointmentId: string
    barbershopId: string
    clientUserId: string
    review: NewReview
  }): Promise<Result<NewReview, 'ALREADY_REVIEWED'>>
  /** R19: avaliações dos agendamentos pedidos (os sem avaliação ficam de fora). */
  reviewsFor(appointmentIds: readonly string[]): Promise<Map<string, NewReview>>
  /** R15: todos os da barbearia em [from, to). */
  listForBarbershop(input: { barbershopId: string; from: Date; to: Date }): Promise<AppointmentRecord[]>
  /** R4: barbearias onde o cliente agendou, da mais recente para a mais antiga. */
  recentBarbershopIds(input: { clientUserId: string; limit: number }): Promise<string[]>
  /** R13: o agendamento pelo id, de qualquer barbearia (quem chama confere barbeiro ou gerente). */
  findById(appointmentId: string): Promise<(AppointmentRecord & { bookedAt: Date }) | null>
  /** Muda o status só se ainda estiver em `from` (duas ações ao mesmo tempo: só uma vale). */
  transition(input: { appointmentId: string; from: AppointmentStatus; to: AppointmentStatus }): Promise<boolean>
  /**
   * R14: conclui (só se ainda em atendimento) e, se veio, grava o pagamento no local como pago,
   * numa transação. Devolve false sem gravar nada se o status mudou no meio do caminho.
   */
  complete(input: {
    appointmentId: string
    barbershopId: string
    payment: (OnSitePayment & { recordedByUserId: string; paidAt: Date }) | null
  }): Promise<boolean>
  /** R13: pendentes ou confirmados do barbeiro, nas barbearias dadas, que tocam [from, to). */
  listCancellableForBarber(input: { barberUserId: string; barbershopIds: string[]; from: Date; to: Date }): Promise<string[]>
  /** Diária (ADR-0026): pendentes ou confirmados do barbeiro, em qualquer barbearia, que tocam [from, to). */
  listActiveForBarber(input: { barberUserId: string; from: Date; to: Date }): Promise<
    Array<{ id: string; barbershopId: string; startsAt: Date; endsAt: Date }>
  >
  /**
   * R15: propostas sem resposta até o horário original ou o proposto (o que vier primeiro) caem (sem
   * job: chamado ao consultar a agenda).
   */
  clearExpiredProposals(now: Date): Promise<void>
  /** R13, R15: tira as propostas do barbeiro, nas barbearias dadas, cujo horário proposto toca [from, to). */
  clearProposalsWithin(input: { barberUserId: string; barbershopIds: string[]; from: Date; to: Date }): Promise<number>
  /**
   * R14–R16: muda o horário (só se status e horário ainda são os de `from`) e limpa a proposta. A
   * constraint de sobreposição vira SLOT_NOT_AVAILABLE; status ou horário mudado, INVALID_STATUS.
   */
  reschedule(input: {
    appointmentId: string
    from: Pick<AppointmentRecord, 'status' | 'startsAt'>
    startsAt: Date
    endsAt: Date
    /**
     * Nova base da antecedência da política (R3, R16): só quando o cliente aceita a proposta do
     * barbeiro. Nulo na remarcação feita pelo próprio cliente, que mantém a base de antes.
     */
    rescheduledAt: Date | null
  }): Promise<Result<true, 'SLOT_NOT_AVAILABLE' | 'INVALID_STATUS'>>
  /** R15: grava a proposta do barbeiro, reservando o horário proposto na mesma constraint. */
  propose(input: {
    appointmentId: string
    from: Pick<AppointmentRecord, 'status' | 'startsAt'>
    startsAt: Date
    endsAt: Date
    proposedAt: Date
  }): Promise<Result<true, 'SLOT_NOT_AVAILABLE' | 'INVALID_STATUS'>>
  /** R15: o cliente recusou; devolve false se não havia proposta. */
  clearProposal(appointmentId: string): Promise<boolean>
  /** Spec 004, R1: cancela só se ainda estiver em `from`, registrando quem, quando e o percentual. */
  cancel(input: {
    appointmentId: string
    from: AppointmentStatus
    cancelledAt: Date
    cancelledBy: CancellationActor
    /** Nulo só quando foi o sistema (pagamento online que não se concretizou). */
    cancelledByUserId: string | null
    refundablePercentage: number
  }): Promise<boolean>
}

/** Do módulo identidade: nome de cada barbeiro. */
export interface BarberNames {
  findNamesByIds(ids: readonly string[]): Promise<Map<string, string>>
}

/**
 * Spec 004, R6, R7: o que acontece com o dinheiro depois de um cancelamento (reembolso da parte
 * recuperável ou cobrança em aberto da retida). Implementada pelo módulo pagamentos (#64); até lá, o
 * adapter padrão não faz nada.
 */
export interface CancellationSettlement {
  settle(input: CancellationPlan & {
    appointmentId: string
    barbershopId: string
    clientUserId: string
    paymentMethod: AppointmentRecord['paymentMethod']
    priceCents: number
    cancelledAt: Date
    cancelledBy: CancellationActor
  }): Promise<void>
}

/** Do módulo avisos (spec 004, R5). */
export interface Notices {
  publish(
    notices: {
      userId: string
      kind: 'appointment_cancelled' | 'reschedule_proposed'
      message: string
      barbershopId?: string
      appointmentId?: string
    }[],
  ): Promise<void>
}

export type ClosureRecord = { id: string; barbershopId: string | null; startsAt: Date; endsAt: Date }

/** Fechamentos de agenda (spec 004, R13). `barbershopId` null = todas as barbearias. */
export interface ClosureRepository {
  create(closure: { userId: string; barbershopId: string | null; startsAt: Date; endsAt: Date }): Promise<ClosureRecord>
  /** Os do barbeiro que ainda não terminaram, por início. */
  listForBarber(input: { userId: string; now: Date }): Promise<ClosureRecord[]>
  /** Devolve false se o fechamento não é do barbeiro. */
  remove(input: { closureId: string; userId: string }): Promise<boolean>
  /** Fechamentos de cada barbeiro (por userId) que valem nesta barbearia e tocam [from, to). */
  busyByBarber(input: { userIds: string[]; barbershopId: string; from: Date; to: Date }): Promise<Map<string, BusyInterval[]>>
}

/**
 * R10, R16: abrir o pagamento online de um agendamento pendente (preço congelado + gorjeta).
 * Implementada pelo módulo pagamentos (`createOnlineCheckout`); a agenda não conhece o provedor.
 */
export interface OnlineCheckout {
  start(input: {
    barbershopId: string
    appointmentId: string
    priceCents: number
    tipCents: number
    description: string
    successUrl: string
    cancelUrl: string
  }): Promise<Result<{ checkoutUrl: string }, 'PAYMENT_UNAVAILABLE' | 'INVALID_TIP'>>
}

/**
 * R19: lançar a comissão do atendimento concluído e pago. Implementada pelo módulo comissões
 * (`createCommissionLedger`); repetir para o mesmo atendimento não lança de novo.
 */
export interface CommissionLedger {
  record(input: {
    appointmentId: string
    barbershopId: string
    membershipId: string
    serviceId: string
    startsAt: Date
    priceCents: number
  }): Promise<void>
}

/**
 * Spec 004, R7: não compareceu sem ter pago → cobrança em aberto. Implementada pelo módulo
 * pagamentos (`createNoShowSettlement`); sem ela, marcar não compareceu só muda o agendamento.
 */
export interface NoShowSettlement {
  settle(input: { appointmentId: string; barbershopId: string; clientUserId: string; priceCents: number }): Promise<void>
}

/**
 * Spec 004, R8, R10: o que impede o cliente de agendar: quanto ele deve em cobranças em aberto
 * (0 = nada) e os bloqueios dele na barbearia. Implementada pelo módulo pagamentos
 * (`createDebtCheck`); sem ela, ninguém é barrado.
 */
export interface DebtCheck {
  openChargesCentsOf(clientUserId: string): Promise<number>
  blocksFor(input: { clientUserId: string; barbershopId: string }): Promise<ClientBlocks>
}

export type AgendaPorts = {
  closures: ClosureRepository
  settlement: CancellationSettlement
  notices: Notices
  catalog: BookingCatalog
  appointments: AppointmentReader & AppointmentRepository
  users: BarberNames
  checkout: OnlineCheckout
  commissions: CommissionLedger
  noShows: NoShowSettlement
  debts: DebtCheck
  /** Falhas que não desfazem a operação já gravada (ex.: acerto do pagamento após o cancelamento). */
  errors: ErrorReporter
  clock: Clock
}
