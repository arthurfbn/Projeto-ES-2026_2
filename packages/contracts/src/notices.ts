import { z } from 'zod'

/** Avisos dentro do sistema (spec 004, R5; ADR-0019): sem e-mail nem push (ADR-0010). */

export const noticeKindSchema = z.enum([
  'appointment_cancelled',
  'reschedule_proposed',
  'gig_invitation',
  'commission_activated',
  'commission_proposed',
])

export const noticeSchema = z.object({
  id: z.uuid(),
  kind: noticeKindSchema,
  message: z.string(),
  barbershopId: z.uuid().nullable(),
  appointmentId: z.uuid().nullable(),
  read: z.boolean(),
  createdAt: z.iso.datetime(),
})

/** GET /me/notices — os mais recentes e o total de não lidos (contador da navbar). */
export const noticeListResponseSchema = z.object({
  notices: z.array(noticeSchema),
  unreadCount: z.number().int(),
})

export type Notice = z.infer<typeof noticeSchema>
export type NoticeListResponse = z.infer<typeof noticeListResponseSchema>
