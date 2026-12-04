import { fail, ok, type Result } from '../../../shared/result'
import { planBlock, planUnblock, type BlockScope } from '../core/blocks'
import type {
  AppointmentSummaries,
  ChargeCatalog,
  ClientBlockRecord,
  ClientBlockRepository,
  OutstandingChargeRepository,
  UserNames,
} from './ports'

type BlockPorts = {
  blocks: ClientBlockRepository
  charges: OutstandingChargeRepository
  appointments: AppointmentSummaries
  catalog: ChargeCatalog
  users: UserNames
}

export type ClientBlockView = ClientBlockRecord & { clientName: string; barberName: string | null }

async function toViews(ports: BlockPorts, blocks: ClientBlockRecord[]): Promise<ClientBlockView[]> {
  const ids = [...new Set(blocks.flatMap((block) => [block.clientUserId, ...(block.barberUserId ? [block.barberUserId] : [])]))]
  const names = await ports.users.findNamesByIds(ids)
  return blocks.map((block) => ({
    ...block,
    clientName: names.get(block.clientUserId) ?? '',
    barberName: block.barberUserId ? (names.get(block.barberUserId) ?? '') : null,
  }))
}

/**
 * R10: bloqueia o cliente de uma cobrança em aberto da barbearia: para a barbearia (gerente) ou só
 * para o barbeiro do atendimento (ele mesmo).
 */
export async function blockClient(
  ports: BlockPorts,
  input: { barbershopId: string; chargeId: string; scope: BlockScope; userId: string },
): Promise<
  Result<ClientBlockView, 'CHARGE_NOT_FOUND' | 'NO_OPEN_CHARGE' | 'NOT_ALLOWED' | 'ALREADY_BLOCKED'>
> {
  const charge = await ports.charges.findById(input.chargeId)
  if (!charge || charge.barbershopId !== input.barbershopId) return fail('CHARGE_NOT_FOUND')

  const [isManager, summaries] = await Promise.all([
    ports.catalog.isManager({ barbershopId: input.barbershopId, userId: input.userId }),
    ports.appointments.summaries([charge.appointmentId]),
  ])
  const plan = planBlock({
    charge: { status: charge.status, barberUserId: summaries.get(charge.appointmentId)?.barberUserId ?? '' },
    scope: input.scope,
    isManager,
    userId: input.userId,
  })
  if (!plan.ok) return plan

  const created = await ports.blocks.create({
    barbershopId: input.barbershopId,
    ...plan.value,
    clientUserId: charge.clientUserId,
    chargeId: charge.id,
    createdByUserId: input.userId,
  })
  if (!created.ok) return created
  const [view] = await toViews(ports, [created.value])
  return view ? ok(view) : fail('CHARGE_NOT_FOUND')
}

/** R10, R11: bloqueios da barbearia: o gerente vê todos; o barbeiro, os que ele criou para si. */
export async function barbershopBlocks(
  ports: BlockPorts,
  input: { barbershopId: string; userId: string },
): Promise<ClientBlockView[]> {
  const [blocks, isManager] = await Promise.all([
    ports.blocks.listForBarbershop(input.barbershopId),
    ports.catalog.isManager(input),
  ])
  return toViews(
    ports,
    blocks.filter((block) => isManager || (block.scope === 'barber' && block.barberUserId === input.userId)),
  )
}

/** R10: desbloquear libera o cliente na hora. */
export async function unblockClient(
  ports: BlockPorts,
  input: { barbershopId: string; blockId: string; userId: string },
): Promise<Result<void, 'BLOCK_NOT_FOUND'>> {
  const block = await ports.blocks.findById(input.blockId)
  if (!block || block.barbershopId !== input.barbershopId) return fail('BLOCK_NOT_FOUND')
  const isManager = await ports.catalog.isManager({ barbershopId: input.barbershopId, userId: input.userId })
  const plan = planUnblock({ block, isManager, userId: input.userId })
  if (!plan.ok) return plan
  await ports.blocks.remove(block.id)
  return ok(undefined)
}
