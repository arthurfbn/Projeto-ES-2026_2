import type { Clock } from '../../../shared/clock'
import { fail, ok, type Result } from '../../../shared/result'
import { planDisputeDecision, planDisputeOpening, type DisputeStatus } from '../core/disputes'
import type {
  AppointmentSummaries,
  AppointmentSummary,
  ChargeCatalog,
  DisputeRecord,
  DisputeRepository,
  OutstandingChargeRecord,
  OutstandingChargeRepository,
  UserNames,
} from './ports'

type DisputePorts = {
  disputes: DisputeRepository
  charges: OutstandingChargeRepository
  appointments: AppointmentSummaries
  catalog: ChargeCatalog
  users: UserNames
  clock: Clock
}

/** R12: o cliente da cobrança em aberto declara ter pago no local. Uma aberta por cobrança. */
export async function openDispute(
  ports: Pick<DisputePorts, 'disputes' | 'charges'>,
  input: { chargeId: string; userId: string; note: string | null },
): Promise<
  Result<{ id: string; status: DisputeStatus }, 'CHARGE_NOT_FOUND' | 'ALREADY_SETTLED' | 'INVALID_NOTE' | 'DISPUTE_ALREADY_OPEN'>
> {
  const charge = await ports.charges.findById(input.chargeId)
  if (!charge) return fail('CHARGE_NOT_FOUND')
  const plan = planDisputeOpening({ charge, userId: input.userId, note: input.note })
  if (!plan.ok) return plan

  const opened = await ports.disputes.open({
    barbershopId: charge.barbershopId,
    chargeId: charge.id,
    clientUserId: charge.clientUserId,
    note: plan.value.note,
  })
  return opened.ok ? ok({ id: opened.value.id, status: opened.value.status }) : opened
}

export type DisputeView = DisputeRecord & {
  clientName: string
  charge: OutstandingChargeRecord
  appointment: AppointmentSummary | null
}

/** R12: as contestações abertas da barbearia, para o gerente decidir; para os demais, NOT_A_MANAGER. */
export async function barbershopDisputes(
  ports: DisputePorts,
  input: { barbershopId: string; userId: string },
): Promise<Result<DisputeView[], 'NOT_A_MANAGER'>> {
  if (!(await ports.catalog.isManager(input))) return fail('NOT_A_MANAGER')
  const disputes = await ports.disputes.listOpenForBarbershop(input.barbershopId)
  const charges = (await Promise.all(disputes.map((dispute) => ports.charges.findById(dispute.chargeId)))).flatMap(
    (charge) => (charge ? [charge] : []),
  )
  const chargeById = new Map(charges.map((charge) => [charge.id, charge]))
  const [summaries, names] = await Promise.all([
    ports.appointments.summaries(charges.map((charge) => charge.appointmentId)),
    ports.users.findNamesByIds([...new Set(disputes.map((dispute) => dispute.clientUserId))]),
  ])
  return ok(
    disputes.flatMap((dispute) => {
      const charge = chargeById.get(dispute.chargeId)
      if (!charge) return []
      return [
        {
          ...dispute,
          clientName: names.get(dispute.clientUserId) ?? '',
          charge,
          appointment: summaries.get(charge.appointmentId) ?? null,
        },
      ]
    }),
  )
}

async function decidable(ports: DisputePorts, input: { barbershopId: string; disputeId: string; userId: string }) {
  const dispute = await ports.disputes.findById(input.disputeId)
  if (!dispute || dispute.barbershopId !== input.barbershopId) return fail('DISPUTE_NOT_FOUND' as const)
  const isManager = await ports.catalog.isManager({ barbershopId: input.barbershopId, userId: input.userId })
  const plan = planDisputeDecision({ dispute, isManager })
  return plan.ok ? ok(dispute) : plan
}

/** R12, CA8: aceita → pagamento no local registrado e cobrança quitada (a restrição cai). */
export async function acceptDispute(
  ports: DisputePorts,
  input: { barbershopId: string; disputeId: string; userId: string; method: 'cash' | 'card' | 'pix' },
): Promise<Result<{ id: string; status: DisputeStatus }, 'DISPUTE_NOT_FOUND' | 'ALREADY_DECIDED'>> {
  const dispute = await decidable(ports, input)
  if (!dispute.ok) return dispute
  const charge = await ports.charges.findById(dispute.value.chargeId)
  if (!charge) return fail('DISPUTE_NOT_FOUND')

  const accepted = await ports.disputes.accept({
    dispute: dispute.value,
    charge,
    method: input.method,
    decidedByUserId: input.userId,
    decidedAt: ports.clock.now(),
  })
  return accepted ? ok({ id: dispute.value.id, status: 'accepted' }) : fail('ALREADY_DECIDED')
}

/** R12, CA8: recusada → a cobrança continua em aberto (o cliente pode contestar de novo). */
export async function rejectDispute(
  ports: DisputePorts,
  input: { barbershopId: string; disputeId: string; userId: string },
): Promise<Result<{ id: string; status: DisputeStatus }, 'DISPUTE_NOT_FOUND' | 'ALREADY_DECIDED'>> {
  const dispute = await decidable(ports, input)
  if (!dispute.ok) return dispute
  const rejected = await ports.disputes.reject({
    disputeId: dispute.value.id,
    decidedByUserId: input.userId,
    decidedAt: ports.clock.now(),
  })
  return rejected ? ok({ id: dispute.value.id, status: 'rejected' }) : fail('ALREADY_DECIDED')
}
