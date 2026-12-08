import { fail, ok, type Result } from '../../../shared/result'
import { checkoutAmounts } from '../core/payment-outcome'
import type { PaymentGateway, PaymentPorts } from './ports'

/**
 * ADR-0013: a sessão de pagamento expira em 30 minutos e, ao expirar, o agendamento pendente é
 * cancelado sem custo. O provedor exige pelo menos 30 minutos a partir da criação: 1 minuto de folga
 * evita recusa pelo atraso da própria requisição.
 */
export const CHECKOUT_TTL_MS = 31 * 60_000

/**
 * R10, R16: abre o pagamento online de um agendamento pendente. Cria o pagamento `pending` (preço
 * congelado e gorjeta separados) e a sessão hospedada no provedor. Sem provedor configurado, ou se
 * o provedor falhar, o pagamento fica `failed` e quem chamou cancela o agendamento.
 */
export async function startCheckout(
  ports: Pick<PaymentPorts, 'payments' | 'clock'> & { gateway: PaymentGateway | null },
  input: {
    barbershopId: string
    appointmentId: string
    priceCents: number
    tipCents: number
    description: string
    successUrl: string
    cancelUrl: string
  },
): Promise<Result<{ checkoutUrl: string }, 'PAYMENT_UNAVAILABLE' | 'INVALID_TIP'>> {
  const amounts = checkoutAmounts({ priceCents: input.priceCents, tipCents: input.tipCents })
  if (!amounts.ok) return amounts
  const { gateway } = ports
  if (!gateway) return fail('PAYMENT_UNAVAILABLE')

  const payment = await ports.payments.createPending({
    barbershopId: input.barbershopId,
    appointmentId: input.appointmentId,
    provider: gateway.provider,
    amountCents: amounts.value.amountCents,
    tipCents: amounts.value.tipCents,
  })
  try {
    const session = await gateway.createCheckout({
      paymentId: payment.id,
      description: input.description,
      amountCents: amounts.value.amountCents,
      tipCents: amounts.value.tipCents,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      expiresAt: new Date(ports.clock.now().getTime() + CHECKOUT_TTL_MS),
    })
    await ports.payments.attachSession({ paymentId: payment.id, providerSessionId: session.providerSessionId })
    return ok({ checkoutUrl: session.checkoutUrl })
  } catch {
    await ports.payments.markFailed(payment.id)
    return fail('PAYMENT_UNAVAILABLE')
  }
}
