import { z } from 'zod'
import { commissionTierSchema } from '@shavey/contracts'
import type { Prisma } from '../../../generated/prisma/client'
import type { Db } from '../../../shared/db/prisma'
import { fail, ok } from '../../../shared/result'
import type { RuleTerms } from '../core/commission-rule'
import type { CommissionRuleRepository, RuleRecord } from '../app/ports'

const ruleSelect = {
  id: true,
  serviceId: true,
  kind: true,
  percentageBp: true,
  fixedCents: true,
  tiers: true,
  validFrom: true,
  validUntil: true,
} satisfies Prisma.CommissionRuleSelect

type Row = Prisma.CommissionRuleGetPayload<{ select: typeof ruleSelect }>

/** Coluna `date` volta como meia-noite UTC; a vigência é a data de calendário (AAAA-MM-DD). */
const toDate = (date: Date) => date.toISOString().slice(0, 10)
const fromDate = (date: string) => new Date(`${date}T00:00:00Z`)

const tiersSchema = z.array(commissionTierSchema)

/** A CHECK do banco garante que cada tipo traz só os seus campos; aqui o TypeScript só os desembrulha. */
function toTerms(row: Row): RuleTerms {
  if (row.kind === 'percentage') return { kind: 'percentage', percentageBp: row.percentageBp ?? 0 }
  if (row.kind === 'fixed') return { kind: 'fixed', fixedCents: row.fixedCents ?? 0 }
  return { kind: 'tiered', tiers: tiersSchema.parse(row.tiers) }
}

const toRecord = (row: Row): RuleRecord => ({
  id: row.id,
  serviceId: row.serviceId,
  terms: toTerms(row),
  validFrom: toDate(row.validFrom),
  validUntil: row.validUntil ? toDate(row.validUntil) : null,
})

function termsColumns(terms: RuleTerms) {
  return {
    kind: terms.kind,
    percentageBp: terms.kind === 'percentage' ? terms.percentageBp : null,
    fixedCents: terms.kind === 'fixed' ? terms.fixedCents : null,
    tiers: terms.kind === 'tiered' ? terms.tiers : undefined,
  }
}

/** A constraint EXCLUDE (23P01) chega embrulhada pelo driver; o nome dela basta para reconhecer. */
const isOverlapViolation = (error: unknown) => {
  const text = error instanceof Error ? error.message : String(error)
  return text.includes('commission_rules_no_overlap') || text.includes('23P01')
}

export function createPrismaCommissionRuleRepository(db: Db): CommissionRuleRepository {
  return {
    async listByMembership(membershipId) {
      const rows = await db.commissionRule.findMany({
        where: { membershipId },
        select: ruleSelect,
        orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }],
      })
      return rows.map(toRecord)
    },

    async findById({ membershipId, ruleId }) {
      const row = await db.commissionRule.findFirst({ where: { id: ruleId, membershipId }, select: ruleSelect })
      return row ? toRecord(row) : null
    },

    async create({ barbershopId, membershipId, rule }) {
      try {
        const row = await db.commissionRule.create({
          data: {
            barbershopId,
            membershipId,
            serviceId: rule.serviceId,
            ...termsColumns(rule.terms),
            validFrom: fromDate(rule.validFrom),
            validUntil: rule.validUntil ? fromDate(rule.validUntil) : null,
          },
          select: ruleSelect,
        })
        return ok(toRecord(row))
      } catch (error) {
        if (isOverlapViolation(error)) return fail('OVERLAPPING_RULE')
        throw error
      }
    },

    async end({ ruleId, validUntil }) {
      const row = await db.commissionRule.update({
        where: { id: ruleId },
        data: { validUntil: fromDate(validUntil) },
        select: ruleSelect,
      })
      return toRecord(row)
    },

    async delete(ruleId) {
      await db.commissionRule.delete({ where: { id: ruleId } })
    },
  }
}
