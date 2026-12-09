import { fail, ok, type Result } from '../../../shared/result'

/**
 * Spec 003, R7a: o barbeiro não agenda consigo mesmo. Com o próprio vínculo escolhido, recusa; com
 * outro barbeiro ou "qualquer barbeiro", ele só sai das opções.
 */
export function excludeSelf<T extends { userId: string; membershipId: string }>(input: {
  barbers: readonly T[]
  clientUserId: string
  requestedMembershipId: string | undefined
}): Result<T[], 'CANNOT_BOOK_SELF'> {
  const requested = input.barbers.find((barber) => barber.membershipId === input.requestedMembershipId)
  if (requested?.userId === input.clientUserId) return fail('CANNOT_BOOK_SELF')
  return ok(input.barbers.filter((barber) => barber.userId !== input.clientUserId))
}
