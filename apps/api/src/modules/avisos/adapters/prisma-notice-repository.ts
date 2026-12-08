import type { Db } from '../../../shared/db/prisma'
import type { NoticeRepository } from '../app/ports'

export function createPrismaNoticeRepository(db: Db): NoticeRepository {
  return {
    async publish(notices) {
      if (notices.length === 0) return
      await db.notice.createMany({ data: notices })
    },

    async listForUser(userId, limit) {
      const [notices, unreadCount] = await Promise.all([
        db.notice.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: limit,
          select: { id: true, kind: true, message: true, barbershopId: true, appointmentId: true, readAt: true, createdAt: true },
        }),
        db.notice.count({ where: { userId, readAt: null } }),
      ])
      return { notices, unreadCount }
    },

    async markAllRead(userId, at) {
      await db.notice.updateMany({ where: { userId, readAt: null }, data: { readAt: at } })
    },
  }
}
