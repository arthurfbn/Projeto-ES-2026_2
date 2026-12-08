import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import type { NoticeListResponse } from '@shavey/contracts'
import type { NoticeRepository } from '../app/ports'

const LIST_LIMIT = 30

/** R5: cada usuário vê só os próprios avisos e marca todos como lidos ao abrir a lista. */
export function registerNoticeRoutes(
  app: FastifyInstance,
  notices: NoticeRepository,
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }

  app.get('/me/notices', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const result = await notices.listForUser(request.user.id, LIST_LIMIT)
    const body: NoticeListResponse = {
      unreadCount: result.unreadCount,
      notices: result.notices.map(({ readAt, createdAt, ...notice }) => ({
        ...notice,
        read: readAt !== null,
        createdAt: createdAt.toISOString(),
      })),
    }
    return reply.send(body)
  })

  app.post('/me/notices/read', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    await notices.markAllRead(request.user.id, new Date())
    return reply.code(204).send()
  })
}
