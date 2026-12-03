import { z } from 'zod'
import { commissionTierSchema } from '@shavey/contracts'
import type { Prisma } from '../../../generated/prisma/client'
import type { Db } from '../../../shared/db/prisma'
import type { ActivationRecord, CommissionRepository, RuleRecord } from '../app/ports'
import type { RuleTerms } from '../core/catalog-rule'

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
  rule: { select: ruleSelect },
} satisfies Prisma.CommissionActivationSelect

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
  rule: toRule(row.rule),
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

    async findActivation({ barbershopId, activationId }) {
      const row = await db.commissionActivation.findFirst({
        where: { id: activationId, barbershopId },
        select: activationSelect,
      })
      return row ? toActivation(row) : null
    },

    async activate({ barbershopId, ruleId, startsOn, endsOn, membershipIds }) {
      const data = membershipIds.map((membershipId) => ({
        barbershopId,
        ruleId,
        membershipId,
        startsOn: fromDate(startsOn),
        endsOn: endsOn ? fromDate(endsOn) : null,
      }))
      // Uma transação: ou todos os barbeiros escolhidos recebem a ativação, ou nenhum.
      const rows = await db.$transaction(
        data.map((activation) => db.commissionActivation.create({ data: activation, select: activationSelect })),
      )
      return rows.map(toActivation)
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
