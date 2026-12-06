import { noticeListResponseSchema, type NoticeListResponse } from '@shavey/contracts'
import { apiGet, apiPostEmpty } from '@/lib/http'

/** Spec 004, R5: avisos de quem entrou e o total de não lidos. */
export function fetchNotices(signal?: AbortSignal): Promise<NoticeListResponse> {
  return apiGet('/me/notices', noticeListResponseSchema, { signal })
}

export function markNoticesRead(): Promise<void> {
  return apiPostEmpty('/me/notices/read')
}
