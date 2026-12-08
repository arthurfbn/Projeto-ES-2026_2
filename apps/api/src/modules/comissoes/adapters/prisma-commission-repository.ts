import { z } from 'zod'
import { commissionTierSchema } from '@shavey/contracts'
import type { Prisma } from '../../../generated/prisma/client'
import type { Db } from '../../../shared/db/prisma'
import type { ActivationRecord, CommissionRepository, EntryRecord, RuleRecord } from '../app/ports'
import type { RuleTerms } from '../core/catalog-rule'
import { monthBounds, monthOf } from '../core/commission-entry'

const ruleSelect = {
  id: true,
  name: true,
  serviceId: true,
  kind: true,
  percentageBp: true,
  fixedCents: true,
  tiers: true,
  durationDays: true,
  weekdays: true,
} satisfies Prisma.CommissionRuleSelect

const activationSelect = {
  id: true,
  membershipId: true,
  startsOn: true,
  endsOn: true,
  createdAt: true,
  acceptance: true,
  rule: { select: ruleSelect },
} satisfies Prisma.CommissionActivationSelect

const entrySelect = {
  id: true,
  appointmentId: true,
  serviceId: true,
  attendedOn: true,
  baseCents: true,
  commissionCents: true,
  rule: { select: ruleSelect },
} satisfies Prisma.CommissionEntrySelect

const dashboardEntrySelect = {
  appointmentId: true,
  membershipId: true,
  barbershopId: true,
  serviceId: true,
  baseCents: true,
  commissionCents: true,
} satisfies Prisma.CommissionEntrySelect

type EntryRow = Prisma.CommissionEntryGetPayload<{ select: typeof entrySelect }>
type RuleRow = Prisma.CommissionRuleGetPayload<{ select: typeof ruleSelect }>
type ActivationRow = Prisma.CommissionActivationGetPayload<{ select: typeof activationSelect }>

/** Coluna `date` volta como meia-noite UTC; a vigência é a data de calendário (AAAA-MM-DD). */
const toDate = (date: Date) => date.toISOString().slice(0, 10)
const fromDate = (date: string) => new Date(`${date}T00:00:00Z`)

const tiersSchema = z.array(commissionTierSchema)

/** A CHECK do banco garante que cada tipo traz só os seus campos; aqui o TypeScript só os desembrulha. */
function toTerms(row: RuleRow): RuleTerms {
  if (row.kind === 'percentage') return { kind: 'percentage', percentageBp: row.percentageBp ?? 0 }
  if (row.kind === 'fixed') return { kind: 'fixed', fixedCents: row.fixedCents ?? 0 }
  return { kind: 'tiered', tiers: tiersSchema.parse(row.tiers) }
}

const toRule = (row: RuleRow): RuleRecord => ({
  id: row.id,
  name: row.name,
  serviceId: row.serviceId,
  terms: toTerms(row),
  durationDays: row.durationDays,
  weekdays: row.weekdays,
})

const toActivation = (row: ActivationRow): ActivationRecord => ({
  id: row.id,
  membershipId: row.membershipId,
  serviceId: row.rule.serviceId,
  startsOn: toDate(row.startsOn),
  endsOn: row.endsOn ? toDate(row.endsOn) : null,
  weekdays: row.rule.weekdays,
  createdAt: row.createdAt,
  acceptance: row.acceptance,
  rule: toRule(row.rule),
})

const toEntry = (row: EntryRow): EntryRecord => ({
  id: row.id,
  appointmentId: row.appointmentId,
  serviceId: row.serviceId,
  attendedOn: toDate(row.attendedOn),
  baseCents: row.baseCents,
  commissionCents: row.commissionCents,
  rule: row.rule ? toRule(row.rule) : null,
})

export function createPrismaCommissionRepository(db: Db): CommissionRepository {
  return {
    async listRules(barbershopId) {
      const rows = await db.commissionRule.findMany({
        where: { barbershopId },
        select: ruleSelect,
        orderBy: { createdAt: 'desc' },
      })
      return rows.map(toRule)
    },

    async findRule({ barbershopId, ruleId }) {
      const row = await db.commissionRule.findFirst({ where: { id: ruleId, barbershopId }, select: ruleSelect })
      return row ? toRule(row) : null
    },

    async ruleNames(ruleIds) {
      const rows = await db.commissionRule.findMany({ where: { id: { in: [...ruleIds] } }, select: { id: true, name: true } })
      return new Map(rows.map((row) => [row.id, row.name]))
    },

    async createRule({ barbershopId, rule }) {
      const { terms } = rule
      const row = await db.commissionRule.create({
        data: {
          barbershopId,
          name: rule.name,
          serviceId: rule.serviceId,
          durationDays: rule.durationDays,
          weekdays: rule.weekdays,
          kind: terms.kind,
          percentageBp: terms.kind === 'percentage' ? terms.percentageBp : null,
          fixedCents: terms.kind === 'fixed' ? terms.fixedCents : null,
          tiers: terms.kind === 'tiered' ? terms.tiers : undefined,
        },
        select: ruleSelect,
      })
      return toRule(row)
    },

    async listActivations(membershipId) {
      const rows = await db.commissionActivation.findMany({
        where: { membershipId },
        select: activationSelect,
        orderBy: [{ startsOn: 'desc' }, { createdAt: 'desc' }],
      })
      return rows.map(toActivation)
    },

    async findActivationById(activationId) {
      const row = await db.commissionActivation.findUnique({ where: { id: activationId }, select: activationSelect })
      return row ? toActivation(row) : null
    },

    async respond({ activationId, accept, respondedAt }) {
      const { count } = await db.commissionActivation.updateMany({
        where: { id: activationId, acceptance: 'pending' },
        data: { acceptance: accept ? 'accepted' : 'declined', respondedAt },
      })
      return count > 0
    },

    async listOpenProposals({ membershipIds, fromDay }) {
      if (membershipIds.length === 0) return []
      const rows = await db.commissionActivation.findMany({
        where: { membershipId: { in: [...membershipIds] }, acceptance: 'pending', startsOn: { gte: fromDate(fromDay) } },
        select: activationSelect,
        orderBy: { startsOn: 'asc' },
      })
      return rows.map(toActivation)
    },

    async findActivation({ barbershopId, activationId }) {
      const row = await db.commissionActivation.findFirst({
        where: { id: activationId, barbershopId },
        select: activationSelect,
      })
      return row ? toActivation(row) : null
    },

    async activate({ barbershopId, ruleId, startsOn, endsOn, membershipIds, pendingMembershipIds = [] }) {
      const pending = new Set(pendingMembershipIds)
      const data = membershipIds.map((membershipId) => ({
        barbershopId,
        ruleId,
        membershipId,
        startsOn: fromDate(startsOn),
        endsOn: endsOn ? fromDate(endsOn) : null,
        acceptance: pending.has(membershipId) ? ('pending' as const) : ('automatic' as const),
      }))
      // Uma transação: ou todos os barbeiros escolhidos recebem a ativação, ou nenhum.
      const rows = await db.$transaction(
        data.map((activation) => db.commissionActivation.create({ data: activation, select: activationSelect })),
      )
      return rows.map(toActivation)
    },

    async recordEntry({ plan, ...appointment }) {
      const month = monthBounds(monthOf(appointment.attendedOn))
      await db.$transaction(async (tx) => {
        // Um lançamento por vez para o mesmo barbeiro: a escalonada depende do faturamento lançado antes.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${appointment.membershipId}))`
        const existing = await tx.commissionEntry.findUnique({
          where: { appointmentId: appointment.appointmentId },
          select: { id: true },
        })
        if (existing) return

        const inMonth = {
          membershipId: appointment.membershipId,
          attendedOn: { gte: fromDate(month.fromDay), lt: fromDate(month.toDay) },
        }
        const [all, ofService] = await Promise.all([
          tx.commissionEntry.aggregate({ where: inMonth, _sum: { baseCents: true } }),
          tx.commissionEntry.aggregate({
            where: { ...inMonth, serviceId: appointment.serviceId },
            _sum: { baseCents: true },
          }),
        ])
        const decided = plan({
          allServicesCents: all._sum.baseCents ?? 0,
          serviceCents: ofService._sum.baseCents ?? 0,
        })

        await tx.commissionEntry.create({
          data: {
            barbershopId: appointment.barbershopId,
            appointmentId: appointment.appointmentId,
            membershipId: appointment.membershipId,
            serviceId: appointment.serviceId,
            attendedOn: fromDate(appointment.attendedOn),
            baseCents: appointment.baseCents,
            commissionCents: decided.commissionCents,
            ruleId: decided.ruleId,
            activationId: decided.activationId,
          },
        })
      })
    },

    async listEntries({ membershipId, fromDay, toDay }) {
      const rows = await db.commissionEntry.findMany({
        where: { membershipId, attendedOn: { gte: fromDate(fromDay), lt: fromDate(toDay) } },
        select: entrySelect,
        orderBy: [{ attendedOn: 'desc' }, { createdAt: 'desc' }],
      })
      return rows.map(toEntry)
    },

    async dashboardEntries({ membershipIds, fromDay, toDay }) {
      if (membershipIds.length === 0) return []
      return db.commissionEntry.findMany({
        where: { membershipId: { in: [...membershipIds] }, attendedOn: { gte: fromDate(fromDay), lt: fromDate(toDay) } },
        select: dashboardEntrySelect,
      })
    },

    async barbershopEntries({ barbershopIds, fromDay, toDay }) {
      if (barbershopIds.length === 0) return []
      return db.commissionEntry.findMany({
        where: { barbershopId: { in: [...barbershopIds] }, attendedOn: { gte: fromDate(fromDay), lt: fromDate(toDay) } },
        select: dashboardEntrySelect,
      })
    },

    async endActivation({ activationId, endsOn }) {
      const row = await db.commissionActivation.update({
        where: { id: activationId },
        data: { endsOn: fromDate(endsOn) },
        select: activationSelect,
      })
      return toActivation(row)
    },
  }
}
