import type { Db } from '../../../shared/db/prisma'
import { fail, ok } from '../../../shared/result'
import type { ClientBlockRepository } from '../app/ports'

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'

const blockSelect = {
  id: true,
  barbershopId: true,
  scope: true,
  barberUserId: true,
  clientUserId: true,
  createdAt: true,
  charge: { select: { settledAt: true } },
} as const

type BlockRow = {
  id: string
  barbershopId: string
  scope: 'barbershop' | 'barber'
  barberUserId: string | null
  clientUserId: string
  createdAt: Date
  charge: { settledAt: Date | null }
}

const toRecord = ({ charge, ...row }: BlockRow) => ({ ...row, chargeSettledAt: charge.settledAt })

/** Bloqueios de cliente (spec 004, R10, R11). */
export function createPrismaClientBlockRepository(db: Db): ClientBlockRepository {
  return {
    async create(input) {
      try {
        const row = await db.clientBlock.create({ data: input, select: blockSelect })
        return ok(toRecord(row))
      } catch (error) {
        // Índices únicos parciais: um da barbearia e um por barbeiro para o mesmo cliente.
        if (isUniqueViolation(error)) return fail('ALREADY_BLOCKED')
        throw error
      }
    },

    async findById(blockId) {
      const row = await db.clientBlock.findUnique({ where: { id: blockId }, select: blockSelect })
      return row ? toRecord(row) : null
    },

    async listForBarbershop(barbershopId) {
      const rows = await db.clientBlock.findMany({
        where: { barbershopId },
        select: blockSelect,
        orderBy: { createdAt: 'desc' },
      })
      return rows.map(toRecord)
    },

    async remove(blockId) {
      await db.clientBlock.deleteMany({ where: { id: blockId } })
    },

    async blocksFor({ clientUserId, barbershopId }) {
      const rows = await db.clientBlock.findMany({
        where: { clientUserId, barbershopId },
        select: { scope: true, barberUserId: true },
      })
      return {
        barbershop: rows.some((row) => row.scope === 'barbershop'),
        barberUserIds: rows.flatMap((row) => (row.barberUserId ? [row.barberUserId] : [])),
      }
    },
  }
}
