import { fail, ok, type Result } from '../../../shared/result'
import { saoPauloDate } from '../core/activation'
import { monthBounds, monthOf, planCommissionEntry } from '../core/commission-entry'
import { countsForCommission } from '../core/proposal'
import { toRuleViews, type RuleView } from './commissions'
import type { CommissionPorts, CommissionRepository, CompletedAppointment, EntryRecord } from './ports'

/**
 * R19, R20: lança a comissão de um atendimento concluído e pago. A regra sai da ativação que vale
 * no dia do atendimento (ADR-0025); sem nenhuma, valor zero e "sem regra". Uma vez por atendimento.
 */
export async function recordCommissionEntry(
  commissions: CommissionRepository,
  appointment: CompletedAppointment,
): Promise<void> {
  // R18b: proposta pendente, recusada ou que caiu não entra na comissão.
  const activations = (await commissions.listActivations(appointment.membershipId)).filter((activation) =>
    countsForCommission(activation.acceptance),
  )
  await commissions.recordEntry({
    ...appointment,
    plan: (monthToDate) =>
      planCommissionEntry({
        activations,
        attendedOn: appointment.attendedOn,
        serviceId: appointment.serviceId,
        baseCents: appointment.baseCents,
        monthToDate,
      }),
  })
}

export type EntryView = {
  id: string
  appointmentId: string
  attendedOn: string
  service: { id: string; name: string }
  baseCents: number
  commissionCents: number
  tipCents: number
  rule: RuleView | null
}

export type EntriesView = {
  month: string
  entries: EntryView[]
  totals: { baseCents: number; commissionCents: number; tipCents: number }
}

async function toEntriesView(
  ports: CommissionPorts,
  input: { barbershopId: string; membershipId: string; month: string | undefined },
): Promise<EntriesView> {
  const month = input.month ?? monthOf(saoPauloDate(ports.clock.now()))
  const records = await ports.commissions.listEntries({ membershipId: input.membershipId, ...monthBounds(month) })

  const rulesOf = records.flatMap((entry) => (entry.rule ? [entry.rule] : []))
  const [rules, tips, services] = await Promise.all([
    toRuleViews(ports, input.barbershopId, rulesOf),
    ports.tips.tipsByAppointment(records.map((entry) => entry.appointmentId)),
    ports.catalog.serviceNames({
      barbershopId: input.barbershopId,
      serviceIds: [...new Set(records.map((entry) => entry.serviceId))],
    }),
  ])
  const ruleById = new Map(rules.map((rule) => [rule.id, rule]))

  const entries = records.map((entry: EntryRecord) => ({
    id: entry.id,
    appointmentId: entry.appointmentId,
    attendedOn: entry.attendedOn,
    service: { id: entry.serviceId, name: services.get(entry.serviceId) ?? '' },
    baseCents: entry.baseCents,
    commissionCents: entry.commissionCents,
    tipCents: tips.get(entry.appointmentId) ?? 0,
    rule: entry.rule ? (ruleById.get(entry.rule.id) ?? null) : null,
  }))
  const sum = (pick: (entry: EntryView) => number) => entries.reduce((total, entry) => total + pick(entry), 0)

  return {
    month,
    entries,
    totals: {
      baseCents: sum((entry) => entry.baseCents),
      commissionCents: sum((entry) => entry.commissionCents),
      tipCents: sum((entry) => entry.tipCents),
    },
  }
}

/** R21: lançamentos do mês de um barbeiro, para o gerente (na Equipe). */
export async function listEntries(
  ports: CommissionPorts,
  input: { barbershopId: string; membershipId: string; month: string | undefined },
): Promise<Result<EntriesView, 'MEMBERSHIP_NOT_FOUND'>> {
  const memberships = await ports.catalog.membershipsIn({
    barbershopId: input.barbershopId,
    membershipIds: [input.membershipId],
  })
  if (memberships.length === 0) return fail('MEMBERSHIP_NOT_FOUND')
  return ok(await toEntriesView(ports, input))
}

/** R21: o barbeiro vê os próprios lançamentos na página do vínculo; para os demais, o vínculo não existe. */
export async function listOwnEntries(
  ports: CommissionPorts,
  input: { membershipId: string; userId: string; month: string | undefined },
): Promise<Result<EntriesView, 'MEMBERSHIP_NOT_FOUND'>> {
  const owner = await ports.catalog.membershipOwner(input.membershipId)
  if (!owner || owner.userId !== input.userId) return fail('MEMBERSHIP_NOT_FOUND')
  return ok(await toEntriesView(ports, { ...input, barbershopId: owner.barbershopId }))
}
