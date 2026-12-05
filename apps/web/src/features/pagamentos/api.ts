import { outstandingChargesResponseSchema, type OutstandingChargesResponse } from '@shavey/contracts'
import { apiGet } from '@/lib/http'

/** Spec 004, R7: as cobranças em aberto de quem entrou. */
export function fetchOutstandingCharges(signal?: AbortSignal): Promise<OutstandingChargesResponse> {
  return apiGet('/me/outstanding-charges', outstandingChargesResponseSchema, { signal })
}
