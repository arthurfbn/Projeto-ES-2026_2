import type { Db } from '../../../shared/db/prisma'
import { fail, ok } from '../../../shared/result'
import type { InvitationRepository } from '../app/ports'
import { saoPauloDate } from '../core/availability'
import type { GigTerms, NewInvitation } from '../core/invitation'
import { isOverlapViolation, toDbDate } from './prisma-availability-repository'

const sentFields = { id: true, kind: true, isExclusive: true, status: true, expiresAt: true } as const

const gigFields = { gigDate: true, gigStartMinute: true, gigEndMinute: true, commissionRuleId: true } as const

const fromDbDate = (date: Date) => date.toISOString().slice(0, 10)

type GigColumns = {
  gigDate: Date | null
  gigStartMinute: number | null
  gigEndMinute: number | null
  commissionRuleId: string | null
}

/** Colunas da diária -> termos (o CHECK garante todas ou nenhuma). */
function toGig({ gigDate, gigStartMinute, gigEndMinute, commissionRuleId }: GigColumns): GigTerms | null {
  if (!gigDate || gigStartMinute === null || gigEndMinute === null || !commissionRuleId) return null
  return { date: fromDbDate(gigDate), startMinute: gigStartMinute, endMinute: gigEndMinute, commissionRuleId }
}

function withGig<T extends GigColumns>(row: T): Omit<T, keyof GigColumns> & { gig: GigTerms | null } {
  const { gigDate, gigStartMinute, gigEndMinute, commissionRuleId, ...rest } = row
  return { ...rest, gig: toGig({ gigDate, gigStartMinute, gigEndMinute, commissionRuleId }) }
}

function toInvitationData({ gig, ...invitation }: NewInvitation) {
  if (!gig) return invitation
  return {
    ...invitation,
    gigDate: toDbDate(gig.date),
    gigStartMinute: gig.startMinute,
    gigEndMinute: gig.endMinute,
    commissionRuleId: gig.commissionRuleId,
  }
}

/** Pendente e ainda válido em `now` (R12). */
const openAt = (now: Date) => ({ status: 'pending' as const, expiresAt: { gt: now } })

export function createPrismaInvitationRepository(db: Db): InvitationRepository {
  return {
    create: (invitation) => db.invitation.create({ data: toInvitationData(invitation), select: sentFields }),

    async findById(invitationId) {
      const row = await db.invitation.findUnique({
        where: { id: invitationId },
        select: {
          id: true,
          barbershopId: true,
          invitedByUserId: true,
          inviteeUserId: true,
          kind: true,
          isExclusive: true,
          status: true,
          expiresAt: true,
          ...gigFields,
        },
      })
      return row ? withGig(row) : null
    },

    async findInviteeSituation(barbershopId, userId, now) {
      const [managers, membership, pending] = await Promise.all([
        db.barbershopManager.count({ where: { barbershopId, userId } }),
        db.barberMembership.findUnique({
          where: { barbershopId_userId: { barbershopId, userId } },
          select: { isActive: true, kind: true },
        }),
        db.invitation.findMany({
          where: { barbershopId, inviteeUserId: userId, ...openAt(now) },
          select: { kind: true },
        }),
      ])
      return {
        isManager: managers > 0,
        membership: !membership
          ? null
          : membership.kind === 'gig'
            ? 'gig'
            : membership.isActive
              ? 'active'
              : 'inactive',
        pendingKinds: pending.map((invitation) => invitation.kind),
      }
    },

    async listPendingForInvitee(userId, now) {
      const rows = await db.invitation.findMany({
        where: { inviteeUserId: userId, ...openAt(now) },
        select: {
          id: true,
          barbershopId: true,
          kind: true,
          isExclusive: true,
          expiresAt: true,
          ...gigFields,
          barbershop: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
      })
      return rows.map(({ barbershop, ...invitation }) => ({ ...withGig(invitation), barbershopName: barbershop.name }))
    },

    async listPendingForBarbershop(barbershopId, now) {
      const rows = await db.invitation.findMany({
        where: { barbershopId, ...openAt(now) },
        select: { id: true, inviteeUserId: true, kind: true, isExclusive: true, expiresAt: true, ...gigFields },
        orderBy: { createdAt: 'desc' },
      })
      return rows.map(withGig)
    },

    async activeMembershipsElsewhere(userId, barbershopId) {
      const rows = await db.barberMembership.findMany({
        where: { userId, isActive: true, barbershopId: { not: barbershopId } },
        select: { id: true, barbershopId: true, isExclusive: true, barbershop: { select: { name: true } } },
        orderBy: { barbershop: { name: 'asc' } },
      })
      return rows.map(({ barbershop, ...membership }) => ({ ...membership, barbershopName: barbershop.name }))
    },

    accept(plan) {
      return db.$transaction(async (tx) => {
        // Só vira aceito se ainda estiver pendente: corrida entre dois aceites (ou aceite e cancelamento).
        const updated = await tx.invitation.updateMany({
          where: { id: plan.invitationId, status: 'pending' },
          data: { status: 'accepted', respondedAt: plan.acceptedAt },
        })
        if (updated.count === 0) return false

        const { grant } = plan
        if (grant.kind === 'manager') {
          await tx.barbershopManager.create({ data: { barbershopId: grant.barbershopId, userId: grant.managerUserId } })
          return true
        }

        const { barberUserId, ...membership } = grant.membership
        // R14c: sai das outras barbearias (só vínculos do próprio barbeiro) e encerra as
        // disponibilidades desses vínculos na data do aceite: a que já valia termina nesse dia,
        // a que só começaria depois deixa de existir.
        if (plan.deactivateMembershipIds.length > 0) {
          const leaving = { membershipId: { in: plan.deactivateMembershipIds }, userId: barberUserId }
          const acceptedOn = toDbDate(saoPauloDate(plan.acceptedAt))
          await tx.barberMembership.updateMany({
            where: { id: { in: plan.deactivateMembershipIds }, userId: barberUserId },
            data: { isActive: false },
          })
          await tx.barberAvailability.deleteMany({ where: { ...leaving, validFrom: { gt: acceptedOn } } })
          await tx.barberAvailability.updateMany({
            where: { ...leaving, OR: [{ validUntil: null }, { validUntil: { gt: acceptedOn } }] },
            data: { validUntil: acceptedOn },
          })
        }
        // ADR-0026: quem já fez diária aqui reaproveita a linha (um vínculo por barbeiro e barbearia),
        // que passa a ser fixo.
        await tx.barberMembership.upsert({
          where: { barbershopId_userId: { barbershopId: grant.barbershopId, userId: barberUserId } },
          create: { ...membership, barbershopId: grant.barbershopId, userId: barberUserId },
          update: { ...membership, kind: 'fixed' },
        })
        return true
      })
    },

    async close(closing) {
      const updated = await db.invitation.updateMany({
        where: { id: closing.invitationId, status: 'pending' },
        data: { status: closing.status, respondedAt: closing.respondedAt },
      })
      return updated.count > 0
    },

    async markExpired(invitationId) {
      await db.invitation.updateMany({ where: { id: invitationId, status: 'pending' }, data: { status: 'expired' } })
    },

    async otherShopAvailabilities({ userId, barbershopId, date }) {
      const day = toDbDate(date)
      const rows = await db.barberAvailability.findMany({
        where: {
          userId,
          barbershopId: { not: barbershopId },
          membership: { isActive: true },
          validFrom: { lte: day },
          OR: [{ validUntil: null }, { validUntil: { gte: day } }],
        },
        select: {
          id: true,
          barbershopId: true,
          weekday: true,
          startMinute: true,
          endMinute: true,
          validFrom: true,
          validUntil: true,
          membership: { select: { barbershop: { select: { name: true } } } },
        },
      })
      return rows.map(({ membership, validFrom, validUntil, ...availability }) => ({
        ...availability,
        barbershopName: membership.barbershop.name,
        validFrom: fromDbDate(validFrom),
        validUntil: validUntil ? fromDbDate(validUntil) : null,
      }))
    },

    async barbershopNames(barbershopIds) {
      const rows = await db.barbershop.findMany({ where: { id: { in: [...barbershopIds] } }, select: { id: true, name: true } })
      return new Map(rows.map((row) => [row.id, row.name]))
    },

    async acceptGig(plan) {
      const { barberUserId, ...membership } = plan.membership
      const toDates = <T extends { validFrom: string; validUntil: string | null }>(availability: T) => ({
        ...availability,
        validFrom: toDbDate(availability.validFrom),
        validUntil: availability.validUntil ? toDbDate(availability.validUntil) : null,
      })
      try {
        const membershipId = await db.$transaction(async (tx) => {
          const updated = await tx.invitation.updateMany({
            where: { id: plan.invitationId, status: 'pending' },
            data: { status: 'accepted', respondedAt: plan.acceptedAt },
          })
          if (updated.count === 0) return null

          // R18: a disponibilidade de outra barbearia que cruza sai daquela data (só as do próprio barbeiro).
          for (const cut of plan.availabilityCuts) {
            const source = await tx.barberAvailability.findFirst({
              where: { id: cut.sourceId, userId: barberUserId },
              select: { membershipId: true, barbershopId: true, userId: true },
            })
            if (!source) continue
            await tx.barberAvailability.delete({ where: { id: cut.sourceId } })
            if (cut.replacements.length > 0) {
              await tx.barberAvailability.createMany({
                data: cut.replacements.map((replacement) => ({ ...source, ...toDates(replacement) })),
              })
            }
          }

          const gigMembership = await tx.barberMembership.upsert({
            where: { barbershopId_userId: { barbershopId: plan.barbershopId, userId: barberUserId } },
            create: { ...membership, kind: 'gig', barbershopId: plan.barbershopId, userId: barberUserId },
            update: { isActive: true, acceptsAppointments: true },
            select: { id: true },
          })
          const services = await tx.service.findMany({
            where: { barbershopId: plan.barbershopId, isActive: true },
            select: { id: true },
          })
          await tx.barberService.createMany({
            data: services.map((service) => ({
              barbershopId: plan.barbershopId,
              membershipId: gigMembership.id,
              serviceId: service.id,
            })),
            skipDuplicates: true,
          })
          await tx.barberAvailability.create({
            data: {
              ...toDates(plan.availability),
              membershipId: gigMembership.id,
              barbershopId: plan.barbershopId,
              userId: barberUserId,
            },
          })
          return gigMembership.id
        })
        return membershipId ? ok({ membershipId }) : fail('INVITATION_NOT_PENDING')
      } catch (error) {
        if (isOverlapViolation(error)) return fail('OVERLAPPING_AVAILABILITY')
        throw error
      }
    },
  }
}
