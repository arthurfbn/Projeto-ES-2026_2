import {
  barbershopChargesResponseSchema,
  chargeCheckoutResponseSchema,
  outstandingChargesResponseSchema,
  settleChargeResponseSchema,
  type BarbershopChargesResponse,
  type OutstandingChargesResponse,
  type SettleChargeRequest,
} from '@shavey/contracts'
import { apiGet, apiPost } from '@/lib/http'

/** Spec 004, R7: as cobranças em aberto de quem entrou. */
export function fetchOutstandingCharges(signal?: AbortSignal): Promise<OutstandingChargesResponse> {
  return apiGet('/me/outstanding-charges', outstandingChargesResponseSchema, { signal })
}

/** R9: o cliente quita online; devolve a URL do pagamento no provedor. */
export async function startChargeCheckout(chargeId: string): Promise<string> {
  return (await apiPost(`/outstanding-charges/${encodeURIComponent(chargeId)}/checkout`, {}, chargeCheckoutResponseSchema))
    .checkoutUrl
}

/** R9: cobranças em aberto da barbearia (gerente: todas; barbeiro: as dos agendamentos dele). */
export function fetchBarbershopCharges(barbershopId: string, signal?: AbortSignal): Promise<BarbershopChargesResponse> {
  return apiGet(`/barbershops/${encodeURIComponent(barbershopId)}/outstanding-charges`, barbershopChargesResponseSchema, {
    signal,
  })
}

/** R9: quitação no local. */
export function settleChargeOnSite(barbershopId: string, chargeId: string, input: SettleChargeRequest) {
  const path = `/barbershops/${encodeURIComponent(barbershopId)}/outstanding-charges/${encodeURIComponent(chargeId)}/settle`
  return apiPost(path, input, settleChargeResponseSchema)
}
