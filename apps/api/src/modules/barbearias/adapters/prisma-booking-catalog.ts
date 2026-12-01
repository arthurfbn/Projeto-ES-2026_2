import type { Db } from '../../../shared/db/prisma'
import { effectiveTerms } from '../core/barber-service'
import { fromDbDate } from './prisma-availability-repository'

/**
 * O que a agenda precisa para os horários livres (spec 003, R5–R8): o serviço desta barbearia e
 * os barbeiros que o realizam, com preço e duração que valem para cada um (R16 da spec 001) e a
 * disponibilidade deles aqui. Implementa a porta `BookingCatalog` do módulo agenda, que não lê
 * tabelas deste módulo (ADR-0003).
 */
export function createPrismaBookingCatalog(db: Db) {
  return {
    /** Nomes de barbearias e serviços para a Agenda (R12, R15). Id desconhecido fica de fora. */
    async labels({ barbershopIds, serviceIds }: { barbershopIds: readonly string[]; serviceIds: readonly string[] }) {
      const [barbershops, services] = await Promise.all([
        db.barbershop.findMany({ where: { id: { in: [...barbershopIds] } }, select: { id: true, name: true } }),
        db.service.findMany({ where: { id: { in: [...serviceIds] } }, select: { id: true, name: true } }),
      ])
      return {
        barbershops: new Map(barbershops.map((shop) => [shop.id, shop.name])),
        services: new Map(services.map((service) => [service.id, service.name])),
      }
    },

    /** Spec 004, R5: gerentes que recebem o aviso de cancelamento. */
    async managerIds(barbershopId: string) {
      const rows = await db.barbershopManager.findMany({ where: { barbershopId }, select: { userId: true } })
      return rows.map((row) => row.userId)
    },

    /** Spec 004, R13: onde o barbeiro pode fechar a agenda (vínculos ativos). */
    async activeBarbershopIds(userId: string) {
      const rows = await db.barberMembership.findMany({ where: { userId, isActive: true }, select: { barbershopId: true } })
      return rows.map((row) => row.barbershopId)
    },

    /** R15: só gerente da barbearia vê a agenda dela. */
    async isManager({ barbershopId, userId }: { barbershopId: string; userId: string }) {
      return (await db.barbershopManager.count({ where: { barbershopId, userId } })) > 0
    },

    async serviceOffer({ barbershopId, serviceId }: { barbershopId: string; serviceId: string }) {
      const service = await db.service.findFirst({
        where: { id: serviceId, barbershopId },
        select: {
          isActive: true,
          priceCents: true,
          durationMinutes: true,
          barberServices: {
            select: {
              priceCents: true,
              durationMinutes: true,
              membership: {
                select: {
                  id: true,
                  userId: true,
                  isActive: true,
                  acceptsAppointments: true,
                  availabilities: {
                    select: { weekday: true, startMinute: true, endMinute: true, validFrom: true, validUntil: true },
                  },
                },
              },
            },
          },
        },
      })
      if (!service) return null

      return {
        serviceIsActive: service.isActive,
        barbers: service.barberServices.map(({ membership, ...own }) => ({
          membershipId: membership.id,
          userId: membership.userId,
          isActive: membership.isActive,
          acceptsAppointments: membership.acceptsAppointments,
          ...effectiveTerms(service, own),
          availability: membership.availabilities.map(({ validFrom, validUntil, ...window }) => ({
            ...window,
            validFrom: fromDbDate(validFrom),
            validUntil: validUntil ? fromDbDate(validUntil) : null,
          })),
        })),
      }
    },
  }
}
