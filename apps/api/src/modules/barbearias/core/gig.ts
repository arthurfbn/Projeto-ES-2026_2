import { fail, ok, type Result } from '../../../shared/result'
import { isValidWindow } from './allowed-shift'
import type { ExistingAvailability, NewAvailability } from './availability'
import type { NewBarberMembership } from './barbershop-creation'
import {
  addDays,
  checkOpen,
  INVITATION_TTL_DAYS,
  type InvitationRecord,
  type InviteeSituation,
  type NewInvitation,
  type OtherMembership,
} from './invitation'

/**
 * Diária (spec 004, R17, R18; ADR-0026): convite para trabalhar numa data, num período do dia, com
 * uma regra de comissão do catálogo. Aceitar cria (ou reaproveita) o vínculo do tipo diária, uma
 * disponibilidade só naquela data e a ativação da regra naquele dia.
 */

/** Data de São Paulo (AAAA-MM-DD) e minutos do dia, como na disponibilidade. */
export type GigPeriod = { date: string; startMinute: number; endMinute: number }

const MINUTE_MS = 60_000

/** Instante de um minuto do dia em São Paulo (fuso fixo -03:00, sem horário de verão desde 2019). */
const saoPauloInstant = (date: string, minute: number) =>
  new Date(Date.parse(`${date}T00:00:00-03:00`) + minute * MINUTE_MS)

/** Dia da semana (0 = domingo) de uma data do calendário, sem depender de fuso. */
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()

/** Data de calendário existente (2026-02-30 não é). */
function isCalendarDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const parsed = new Date(`${date}T12:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
}

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 24 * 60 * MINUTE_MS).toISOString().slice(0, 10)
}

const periodBounds = (period: GigPeriod) => ({
  startsAt: saoPauloInstant(period.date, period.startMinute),
  endsAt: saoPauloInstant(period.date, period.endMinute),
})

export type GigInvitationError =
  | 'USER_NOT_FOUND'
  | 'ALREADY_BARBER'
  | 'INACTIVE_MEMBERSHIP'
  | 'INVALID_GIG_PERIOD'
  | 'GIG_IN_PAST'
  | 'RULE_NOT_FOUND'
  | 'RULE_NOT_ON_WEEKDAY'

/**
 * R17: o gerente convida um usuário cadastrado. Quem tem vínculo fixo aqui (ativo ou inativo) não
 * recebe diária; quem já fez diária aqui pode receber outra, e várias pendentes (datas diferentes)
 * convivem. O período segue as regras da disponibilidade e começa no futuro; a regra de comissão é
 * do catálogo desta barbearia e vale naquele dia da semana. Expira em 7 dias ou no início do período.
 */
export function planGigInvitation(input: {
  barbershopId: string
  invitedByUserId: string
  invitee: { id: string; situation: InviteeSituation } | null
  period: GigPeriod
  /** Regra do catálogo desta barbearia (null = não encontrada). Dias vazios = todos. */
  rule: { id: string; weekdays: readonly number[] } | null
  now: Date
}): Result<NewInvitation, GigInvitationError> {
  const { invitee, period, rule, now } = input
  if (!invitee) return fail('USER_NOT_FOUND')
  if (invitee.situation.membership === 'active') return fail('ALREADY_BARBER')
  if (invitee.situation.membership === 'inactive') return fail('INACTIVE_MEMBERSHIP')

  if (!isCalendarDate(period.date)) return fail('INVALID_GIG_PERIOD')
  const weekday = weekdayOf(period.date)
  if (!isValidWindow({ weekday, startMinute: period.startMinute, endMinute: period.endMinute })) {
    return fail('INVALID_GIG_PERIOD')
  }
  const { startsAt } = periodBounds(period)
  if (startsAt.getTime() <= now.getTime()) return fail('GIG_IN_PAST')

  if (!rule) return fail('RULE_NOT_FOUND')
  if (rule.weekdays.length > 0 && !rule.weekdays.includes(weekday)) return fail('RULE_NOT_ON_WEEKDAY')

  const inSevenDays = addDays(now, INVITATION_TTL_DAYS)
  return ok({
    barbershopId: input.barbershopId,
    invitedByUserId: input.invitedByUserId,
    inviteeUserId: invitee.id,
    kind: 'gig',
    isExclusive: false,
    createdAt: now,
    expiresAt: startsAt < inSevenDays ? startsAt : inSevenDays,
    gig: { ...period, commissionRuleId: rule.id },
  })
}

/** Disponibilidade do convidado em outra barbearia (vínculo ativo). */
export type OtherShopAvailability = ExistingAvailability & { id: string; barbershopId: string; barbershopName: string }

/** Agendamento ativo (pendente ou confirmado) do convidado em outra barbearia. */
export type OtherShopAppointment = {
  id: string
  barbershopId: string
  barbershopName: string
  startsAt: Date
  endsAt: Date
}

type Interval = { startsAt: Date; endsAt: Date }

/** R18: o que a diária atropela numa outra barbearia. */
export type GigConflict = {
  barbershopId: string
  barbershopName: string
  /** Trechos do período a fechar, em ordem, sem sobreposição. */
  intervals: Interval[]
  /** Agendamentos que o fechamento cancela. */
  appointments: Array<Interval & { id: string }>
}

/** A disponibilidade vale na data da diária e cruza os minutos dela. */
function crossesGig(availability: ExistingAvailability, gig: GigPeriod): boolean {
  return (
    availability.weekday === weekdayOf(gig.date) &&
    availability.validFrom <= gig.date &&
    (availability.validUntil === null || availability.validUntil >= gig.date) &&
    availability.startMinute < gig.endMinute &&
    gig.startMinute < availability.endMinute
  )
}

/** Junta intervalos que se cruzam ou se encostam. */
function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
  return sorted.reduce<Interval[]>((merged, interval) => {
    const last = merged.at(-1)
    if (last && interval.startsAt.getTime() <= last.endsAt.getTime()) {
      if (interval.endsAt > last.endsAt) last.endsAt = interval.endsAt
      return merged
    }
    merged.push({ ...interval })
    return merged
  }, [])
}

/**
 * R18 (ADR-0026): conflita a disponibilidade em outra barbearia que cruza o período (com ou sem
 * agendamento) e os agendamentos em outra barbearia dentro dele. Por barbearia, em ordem de nome.
 */
export function findGigConflicts(input: {
  gig: GigPeriod
  availabilities: readonly OtherShopAvailability[]
  appointments: readonly OtherShopAppointment[]
}): GigConflict[] {
  const { gig } = input
  const bounds = periodBounds(gig)
  const clip = (interval: Interval): Interval => ({
    startsAt: interval.startsAt > bounds.startsAt ? interval.startsAt : bounds.startsAt,
    endsAt: interval.endsAt < bounds.endsAt ? interval.endsAt : bounds.endsAt,
  })

  const byShop = new Map<string, { name: string; intervals: Interval[]; appointments: GigConflict['appointments'] }>()
  const shop = (barbershopId: string, name: string) => {
    const existing = byShop.get(barbershopId)
    if (existing) return existing
    const created = { name, intervals: [], appointments: [] as GigConflict['appointments'] }
    byShop.set(barbershopId, created)
    return created
  }

  for (const availability of input.availabilities) {
    if (!crossesGig(availability, gig)) continue
    shop(availability.barbershopId, availability.barbershopName).intervals.push({
      startsAt: saoPauloInstant(gig.date, Math.max(availability.startMinute, gig.startMinute)),
      endsAt: saoPauloInstant(gig.date, Math.min(availability.endMinute, gig.endMinute)),
    })
  }
  for (const appointment of input.appointments) {
    if (!(appointment.startsAt < bounds.endsAt && bounds.startsAt < appointment.endsAt)) continue
    const entry = shop(appointment.barbershopId, appointment.barbershopName)
    entry.intervals.push(clip(appointment))
    entry.appointments.push({ id: appointment.id, startsAt: appointment.startsAt, endsAt: appointment.endsAt })
  }

  return [...byShop.entries()]
    .map(([barbershopId, entry]) => ({
      barbershopId,
      barbershopName: entry.name,
      intervals: mergeIntervals(entry.intervals),
      appointments: entry.appointments.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()),
    }))
    .sort((a, b) => a.barbershopName.localeCompare(b.barbershopName, 'pt-BR'))
}

/**
 * A disponibilidade de outra barbearia que cruza a diária sai daquela data: o que valia antes e
 * depois continua, e no próprio dia fica só o que não cruza (o banco não deixa o barbeiro ter
 * janelas sobrepostas, em nenhuma barbearia).
 */
function cutAround(availability: OtherShopAvailability, gig: GigPeriod): NewAvailability[] {
  const window = { weekday: availability.weekday, startMinute: availability.startMinute, endMinute: availability.endMinute }
  const onGigDay = { validFrom: gig.date, validUntil: gig.date }
  const pieces: NewAvailability[] = []
  if (availability.validFrom < gig.date) {
    pieces.push({ ...window, validFrom: availability.validFrom, validUntil: shiftDate(gig.date, -1) })
  }
  if (availability.validUntil === null || availability.validUntil > gig.date) {
    pieces.push({ ...window, validFrom: shiftDate(gig.date, 1), validUntil: availability.validUntil })
  }
  if (availability.startMinute < gig.startMinute) {
    pieces.push({ ...window, endMinute: gig.startMinute, ...onGigDay })
  }
  if (availability.endMinute > gig.endMinute) {
    pieces.push({ ...window, startMinute: gig.endMinute, ...onGigDay })
  }
  return pieces
}

export type GigAcceptancePlan = {
  invitationId: string
  acceptedAt: Date
  barbershopId: string
  /** Criado como vínculo do tipo diária ou, se já existe o de diária aqui, reativado. */
  membership: NewBarberMembership
  /** O período como disponibilidade só naquela data. */
  availability: NewAvailability
  /** R13: um fechamento por trecho que cruza, em cada outra barbearia. */
  closures: Array<{ barbershopId: string } & Interval>
  /** Disponibilidades de outras barbearias trocadas pelos pedaços que não cruzam. */
  availabilityCuts: Array<{ sourceId: string; replacements: NewAvailability[] }>
  /** A regra do convite, ativada para o vínculo de diária só na data. */
  activation: { ruleId: string; date: string }
}

export type GigAcceptanceError =
  | 'INVITATION_NOT_FOUND'
  | 'INVITATION_NOT_PENDING'
  | 'INVITATION_EXPIRED'
  | 'ALREADY_BARBER'
  | 'EXCLUSIVE_MEMBERSHIP_ELSEWHERE'
  | 'GIG_CONFLICTS'

/**
 * R17, R18: só o convidado aceita, convite pendente e não expirado (expira no início do período).
 * Com vínculo exclusivo ativo em outra barbearia não aceita. Com conflitos, só aceita escolhendo
 * fechar a agenda (`closeConflicts`), que fecha os trechos e recorta as disponibilidades que cruzam.
 */
export function planGigAcceptance(input: {
  invitation: InvitationRecord
  userId: string
  now: Date
  /** Vínculo do convidado nesta barbearia agora. */
  membershipHere: InviteeSituation['membership']
  otherMemberships: readonly OtherMembership[]
  availabilities: readonly OtherShopAvailability[]
  appointments: readonly OtherShopAppointment[]
  closeConflicts: boolean
}): Result<GigAcceptancePlan, GigAcceptanceError> {
  const { invitation, now } = input
  if (invitation.inviteeUserId !== input.userId || !invitation.gig) return fail('INVITATION_NOT_FOUND')
  const open = checkOpen(invitation, now)
  if (!open.ok) return open
  if (input.membershipHere === 'active' || input.membershipHere === 'inactive') return fail('ALREADY_BARBER')
  if (input.otherMemberships.some((membership) => membership.isExclusive)) return fail('EXCLUSIVE_MEMBERSHIP_ELSEWHERE')

  const { commissionRuleId, ...gig } = invitation.gig
  const conflicts = findGigConflicts({ gig, availabilities: input.availabilities, appointments: input.appointments })
  if (conflicts.length > 0 && !input.closeConflicts) return fail('GIG_CONFLICTS')

  return ok({
    invitationId: invitation.id,
    acceptedAt: now,
    barbershopId: invitation.barbershopId,
    membership: {
      barberUserId: input.userId,
      hiredAt: now,
      approvedByUserId: invitation.invitedByUserId,
      isExclusive: false,
      acceptsAppointments: true,
      isActive: true,
    },
    availability: {
      weekday: weekdayOf(gig.date),
      startMinute: gig.startMinute,
      endMinute: gig.endMinute,
      validFrom: gig.date,
      validUntil: gig.date,
    },
    closures: conflicts.flatMap((conflict) =>
      conflict.intervals.map((interval) => ({ barbershopId: conflict.barbershopId, ...interval })),
    ),
    availabilityCuts: input.availabilities
      .filter((availability) => crossesGig(availability, gig))
      .map((availability) => ({ sourceId: availability.id, replacements: cutAround(availability, gig) })),
    activation: { ruleId: commissionRuleId, date: gig.date },
  })
}
