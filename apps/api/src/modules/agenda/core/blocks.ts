import { fail, ok, type Result } from '../../../shared/result'

/** Bloqueios do cliente numa barbearia (spec 004, R10): da barbearia inteira e de barbeiros. */
export type ClientBlocks = { barbershop: boolean; barberUserIds: readonly string[] }

/**
 * R10: bloqueado pela barbearia não agenda nela; bloqueado por um barbeiro não agenda com ele, e em
 * "qualquer barbeiro" ele sai das opções.
 */
export function applyClientBlocks<T extends { userId: string; membershipId: string }>(input: {
  barbers: readonly T[]
  requestedMembershipId: string | undefined
  blocks: ClientBlocks
}): Result<T[], 'CLIENT_BLOCKED'> {
  if (input.blocks.barbershop) return fail('CLIENT_BLOCKED')
  const blocked = new Set(input.blocks.barberUserIds)
  if (input.requestedMembershipId) {
    const requested = input.barbers.find((barber) => barber.membershipId === input.requestedMembershipId)
    if (requested && blocked.has(requested.userId)) return fail('CLIENT_BLOCKED')
    return ok([...input.barbers])
  }
  return ok(input.barbers.filter((barber) => !blocked.has(barber.userId)))
}
