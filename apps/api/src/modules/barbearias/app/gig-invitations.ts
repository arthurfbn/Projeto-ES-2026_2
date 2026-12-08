import { fail, ok, type Result } from '../../../shared/result'
import {
  findGigConflicts,
  planGigAcceptance,
  planGigInvitation,
  type GigAcceptanceError,
  type GigConflict,
  type GigInvitationError,
  type GigPeriod,
  type OtherShopAppointment,
} from '../core/gig'
import type { GigTerms, InvitationRecord } from '../core/invitation'
import type { BarbershopPorts, GigPorts, SentInvitationRecord } from './ports'

type Unavailable = 'GIG_UNAVAILABLE'

const MINUTE_MS = 60_000
const saoPauloInstant = (date: string, minute: number) =>
  new Date(Date.parse(`${date}T00:00:00-03:00`) + minute * MINUTE_MS)

const hhmm = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`

const ddmm = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

/**
 * R17 (ADR-0026): o gerente (já autorizado na rota) convida um usuário cadastrado para uma diária,
 * com data, período e uma regra do catálogo desta barbearia. O convidado recebe um aviso.
 */
export async function inviteToGig(
  ports: BarbershopPorts,
  input: { barbershopId: string; invitedByUserId: string; email: string; ruleId: string } & GigPeriod,
): Promise<Result<SentInvitationRecord, GigInvitationError | Unavailable>> {
  const gig = ports.gig
  if (!gig) return fail('GIG_UNAVAILABLE')
  const now = ports.clock.now()
  const found = await ports.users.findIdByEmail(input.email)
  const invitee = found
    ? { id: found.id, situation: await ports.invitations.findInviteeSituation(input.barbershopId, found.id, now) }
    : null
  const rule = await gig.commissions.findRule({ barbershopId: input.barbershopId, ruleId: input.ruleId })

  const plan = planGigInvitation({
    barbershopId: input.barbershopId,
    invitedByUserId: input.invitedByUserId,
    invitee,
    period: { date: input.date, startMinute: input.startMinute, endMinute: input.endMinute },
    rule,
    now,
  })
  if (!plan.ok) return plan

  const invitation = await ports.invitations.create(plan.value)
  const barbershop = await ports.barbershops.findById(input.barbershopId)
  await gig.notices.publish([
    {
      userId: plan.value.inviteeUserId,
      kind: 'gig_invitation',
      barbershopId: input.barbershopId,
      message: `${barbershop?.name ?? 'Uma barbearia'} convidou você para uma diária em ${ddmm(input.date)}, das ${hhmm(input.startMinute)} às ${hhmm(input.endMinute)}.`,
    },
  ])
  return ok(invitation)
}

/** A diária como as listas mostram: com o nome da regra proposta. */
export type GigView = Omit<GigTerms, 'commissionRuleId'> & { ruleName: string }

/** Troca o id da regra pelo nome (comissões é dono do catálogo). */
export async function withRuleNames<T extends { gig: GigTerms | null }>(
  ports: BarbershopPorts,
  invitations: T[],
): Promise<Array<Omit<T, 'gig'> & { gig: GigView | null }>> {
  const ruleIds = invitations.flatMap((invitation) => (invitation.gig ? [invitation.gig.commissionRuleId] : []))
  const names = ruleIds.length > 0 && ports.gig ? await ports.gig.commissions.ruleNames(ruleIds) : new Map<string, string>()
  return invitations.map(({ gig, ...invitation }) => {
    if (!gig) return { ...invitation, gig: null }
    const { commissionRuleId, ...terms } = gig
    return { ...invitation, gig: { ...terms, ruleName: names.get(commissionRuleId) ?? '' } }
  })
}

/** O que a agenda do convidado tem fora desta barbearia, no período da diária. */
async function agendaElsewhere(ports: BarbershopPorts, gig: GigPorts, invitation: InvitationRecord & { gig: GigTerms }) {
  const { date, startMinute, endMinute } = invitation.gig
  const [availabilities, appointments] = await Promise.all([
    ports.invitations.otherShopAvailabilities({ userId: invitation.inviteeUserId, barbershopId: invitation.barbershopId, date }),
    gig.schedule.activeAppointments({
      userId: invitation.inviteeUserId,
      from: saoPauloInstant(date, startMinute),
      to: saoPauloInstant(date, endMinute),
    }),
  ])
  const elsewhere = appointments.filter((appointment) => appointment.barbershopId !== invitation.barbershopId)
  const names = await ports.invitations.barbershopNames([...new Set(elsewhere.map((appointment) => appointment.barbershopId))])
  const named: OtherShopAppointment[] = elsewhere.map((appointment) => ({
    ...appointment,
    barbershopName: names.get(appointment.barbershopId) ?? '',
  }))
  return { availabilities, appointments: named }
}

/** Convite de diária do próprio usuário (de outra pessoa ou de outro tipo "não existe"). */
async function findOwnGig(ports: BarbershopPorts, invitationId: string, userId: string) {
  const invitation = await ports.invitations.findById(invitationId)
  if (!invitation || invitation.kind !== 'gig' || !invitation.gig || invitation.inviteeUserId !== userId) return null
  return { ...invitation, gig: invitation.gig }
}

/** R18: a tela de conflitos, antes de aceitar. */
export async function previewGigConflicts(
  ports: BarbershopPorts,
  input: { invitationId: string; userId: string },
): Promise<Result<GigConflict[], 'INVITATION_NOT_FOUND' | Unavailable>> {
  if (!ports.gig) return fail('GIG_UNAVAILABLE')
  const invitation = await findOwnGig(ports, input.invitationId, input.userId)
  if (!invitation) return fail('INVITATION_NOT_FOUND')
  return ok(findGigConflicts({ gig: invitation.gig, ...(await agendaElsewhere(ports, ports.gig, invitation)) }))
}

/**
 * R17, R18 (ADR-0026): o convidado aceita a diária. Não é uma transação única: primeiro os
 * fechamentos nas outras barbearias (cancelando os agendamentos de lá), depois o vínculo, a
 * disponibilidade da data e os serviços, por último a ativação da regra de comissão naquele dia.
 */
export async function acceptGigInvitation(
  ports: BarbershopPorts,
  input: { invitationId: string; userId: string; closeConflicts: boolean },
): Promise<Result<{ barbershopId: string; kind: 'gig' }, GigAcceptanceError | 'OVERLAPPING_AVAILABILITY' | Unavailable>> {
  const gig = ports.gig
  if (!gig) return fail('GIG_UNAVAILABLE')
  const invitation = await findOwnGig(ports, input.invitationId, input.userId)
  if (!invitation) return fail('INVITATION_NOT_FOUND')

  const now = ports.clock.now()
  const [situation, otherMemberships, agenda] = await Promise.all([
    ports.invitations.findInviteeSituation(invitation.barbershopId, input.userId, now),
    ports.invitations.activeMembershipsElsewhere(input.userId, invitation.barbershopId),
    agendaElsewhere(ports, gig, invitation),
  ])
  const plan = planGigAcceptance({
    invitation,
    userId: input.userId,
    now,
    membershipHere: situation.membership,
    otherMemberships,
    ...agenda,
    closeConflicts: input.closeConflicts,
  })
  if (!plan.ok) {
    if (plan.error === 'INVITATION_EXPIRED') await ports.invitations.markExpired(invitation.id)
    return plan
  }

  // Primeiro o aceite, numa transação que já corta a disponibilidade das outras barbearias naquela
  // data: se ele falhar (duplo clique, duas abas, sobreposição), nada foi fechado nem cancelado.
  const accepted = await ports.invitations.acceptGig(plan.value)
  if (!accepted.ok) return accepted

  // Depois, o que mora em outros módulos e não entra na transação. O aceite já vale: uma falha vai
  // para o relatório de erros, para ser tratada à mão, em vez de desfazer a diária.
  for (const closure of plan.value.closures) {
    try {
      await gig.schedule.close({ userId: input.userId, ...closure })
    } catch (error) {
      gig.errors.capture(error, { step: 'gig_conflict_closure', invitationId: invitation.id, barbershopId: closure.barbershopId })
    }
  }
  try {
    await gig.commissions.activateForDay({
      barbershopId: invitation.barbershopId,
      ruleId: plan.value.activation.ruleId,
      membershipId: accepted.value.membershipId,
      date: plan.value.activation.date,
    })
  } catch (error) {
    // Sem a regra, a comissão do dia sairia zero sem ninguém saber (ODS 8): o gerente precisa ativar à mão.
    gig.errors.capture(error, { step: 'gig_commission_activation', invitationId: invitation.id, membershipId: accepted.value.membershipId })
  }
  return ok({ barbershopId: invitation.barbershopId, kind: 'gig' })
}
