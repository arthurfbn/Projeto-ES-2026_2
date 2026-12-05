import {
  chargeDisputeListResponseSchema,
  chargeDisputeResponseSchema,
  type AcceptDisputeRequest,
  type ChargeDisputeListResponse,
  type OpenDisputeRequest,
  clientBlockListResponseSchema,
  clientBlockResponseSchema,
  type ClientBlockListResponse,
  type CreateBlockRequest,
  barbershopChargesResponseSchema,
  chargeCheckoutResponseSchema,
  outstandingChargesResponseSchema,
  settleChargeResponseSchema,
  type BarbershopChargesResponse,
  type OutstandingChargesResponse,
  type SettleChargeRequest,
} from '@shavey/contracts'
import { apiDelete, apiGet, apiPost } from '@/lib/http'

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

const blocksPath = (barbershopId: string) => `/barbershops/${encodeURIComponent(barbershopId)}/blocks`

/** R10, R11: bloqueios da barbearia (gerente: todos; barbeiro: os dele). */
export function fetchClientBlocks(barbershopId: string, signal?: AbortSignal): Promise<ClientBlockListResponse> {
  return apiGet(blocksPath(barbershopId), clientBlockListResponseSchema, { signal })
}

/** R10: bloqueia o cliente de uma cobrança em aberto. */
export async function createClientBlock(barbershopId: string, input: CreateBlockRequest) {
  return (await apiPost(blocksPath(barbershopId), input, clientBlockResponseSchema)).block
}

export function removeClientBlock(barbershopId: string, blockId: string): Promise<void> {
  return apiDelete(`${blocksPath(barbershopId)}/${encodeURIComponent(blockId)}`)
}

/** R12: o cliente contesta a cobrança (declara ter pago no local). */
export async function openDispute(chargeId: string, input: OpenDisputeRequest) {
  return (await apiPost(`/outstanding-charges/${encodeURIComponent(chargeId)}/disputes`, input, chargeDisputeResponseSchema)).dispute
}

const disputesPath = (barbershopId: string) => `/barbershops/${encodeURIComponent(barbershopId)}/disputes`

/** R12: as contestações abertas da barbearia (só gerente). */
export function fetchChargeDisputes(barbershopId: string, signal?: AbortSignal): Promise<ChargeDisputeListResponse> {
  return apiGet(disputesPath(barbershopId), chargeDisputeListResponseSchema, { signal })
}

export async function decideDispute(
  barbershopId: string,
  disputeId: string,
  decision: { action: 'accept'; body: AcceptDisputeRequest } | { action: 'reject' },
) {
  const path = `${disputesPath(barbershopId)}/${encodeURIComponent(disputeId)}/${decision.action}`
  return (await apiPost(path, decision.action === 'accept' ? decision.body : {}, chargeDisputeResponseSchema)).dispute
}
