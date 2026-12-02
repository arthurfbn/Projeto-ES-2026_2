import type { Clock } from '../../../shared/clock'
import type { Result } from '../../../shared/result'
import type { AppointmentPlan } from '../core/booking'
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
}

/** Agendamentos ativos (R5) e do dia (R8), lidos da tabela `appointments`. */
export interface AppointmentReader {
  /** Agendamentos ativos de cada barbeiro (por userId), em qualquer barbearia, que tocam [from, to). */
  busyByBarber(input: { userIds: string[]; from: Date; to: Date }): Promise<Map<string, BusyInterval[]>>
  /** Agendamentos no dia naquela barbearia, por vínculo (R8). */
  countsOnDay(input: { barbershopId: string; from: Date; to: Date }): Promise<Map<string, number>>
}

export type NewAppointment = AppointmentPlan & {
  barbershopId: string
  clientUserId: string
  barberUserId: string
  serviceId: string
}

export type AppointmentRecord = NewAppointment & { id: string }

export interface AppointmentRepository {
  /** Traduz a constraint de sobreposição do banco (corrida entre dois clientes, CA8) em erro de domínio. */
  create(appointment: NewAppointment): Promise<Result<AppointmentRecord, 'SLOT_NOT_AVAILABLE'>>
  /** R12: os que o usuário marcou como cliente ou atende como barbeiro, com início a partir de `from`. */
  listForUser(input: { userId: string; from: Date }): Promise<AppointmentRecord[]>
  /** R15: todos os da barbearia em [from, to). */
  listForBarbershop(input: { barbershopId: string; from: Date; to: Date }): Promise<AppointmentRecord[]>
  /** R4: barbearias onde o cliente agendou, da mais recente para a mais antiga. */
  recentBarbershopIds(input: { clientUserId: string; limit: number }): Promise<string[]>
}

/** Do módulo identidade: nome de cada barbeiro. */
export interface BarberNames {
  findNamesByIds(ids: readonly string[]): Promise<Map<string, string>>
}

export type AgendaPorts = {
  catalog: BookingCatalog
  appointments: AppointmentReader & AppointmentRepository
  users: BarberNames
  clock: Clock
}
