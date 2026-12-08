import type { Db } from '../../../shared/db/prisma'

/**
 * O que o módulo comissões precisa saber desta barbearia: gerência, vínculos e serviços (spec 003,
 * R18, R18a). Implementa a porta `CommissionCatalog` dele, que não lê tabelas deste módulo (ADR-0003).
 */
export function createPrismaCommissionCatalog(db: Db) {
  return {
    async isManager({ barbershopId, userId }: { barbershopId: string; userId: string }) {
      return (await db.barbershopManager.count({ where: { barbershopId, userId } })) > 0
    },

    membershipsIn: ({ barbershopId, membershipIds }: { barbershopId: string; membershipIds: readonly string[] }) =>
      db.barberMembership.findMany({
        where: { barbershopId, id: { in: [...membershipIds] } },
        select: { id: true, userId: true },
      }),

    membershipOwner: (membershipId: string) =>
      db.barberMembership.findUnique({ where: { id: membershipId }, select: { barbershopId: true, userId: true } }),

    async servicesOfMembership(membershipId: string) {
      const rows = await db.barberService.findMany({ where: { membershipId }, select: { serviceId: true } })
      return rows.map((row) => row.serviceId)
    },

    async membershipsOfUser(userId: string) {
      const rows = await db.barberMembership.findMany({
        where: { userId },
        select: { id: true, barbershopId: true, barbershop: { select: { name: true } } },
        orderBy: { hiredAt: 'asc' },
      })
      return rows.map((row) => ({ id: row.id, barbershopId: row.barbershopId, barbershopName: row.barbershop.name }))
    },

    managedBarbershops: async (userId: string) =>
      (
        await db.barbershopManager.findMany({
          where: { userId },
          select: { barbershop: { select: { id: true, name: true } } },
          orderBy: { barbershop: { name: 'asc' } },
        })
      ).map((row) => row.barbershop),

    membershipsOfBarbershops: (barbershopIds: readonly string[]) =>
      db.barberMembership.findMany({
        where: { barbershopId: { in: [...barbershopIds] } },
        select: { id: true, userId: true, barbershopId: true },
        orderBy: { hiredAt: 'asc' },
      }),

    async serviceNames({ barbershopId, serviceIds }: { barbershopId: string; serviceIds: readonly string[] }) {
      if (serviceIds.length === 0) return new Map<string, string>()
      const services = await db.service.findMany({
        where: { barbershopId, id: { in: [...serviceIds] } },
        select: { id: true, name: true },
      })
      return new Map(services.map((service) => [service.id, service.name]))
    },
  }
}
