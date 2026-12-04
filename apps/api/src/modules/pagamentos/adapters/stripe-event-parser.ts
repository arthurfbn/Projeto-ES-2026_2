import Stripe from 'stripe'
import { fail, ok } from '../../../shared/result'
import { z } from 'zod'
import type { PaymentEventParser } from '../app/ports'

/** O que usamos da sessão de Checkout no webhook (validado: é entrada externa). */
const sessionSchema = z.object({
  metadata: z.object({ paymentId: z.uuid() }).nullable(),
  payment_status: z.string(),
  payment_intent: z.union([z.string(), z.object({ id: z.string() })]).nullable(),
})

/**
 * Porta `PaymentEventParser`: valida a assinatura com o **corpo cru** e o segredo do webhook, e traduz
 * `checkout.session.completed` (pago) e `checkout.session.expired`. Outros eventos, ou sessões que não
 * são nossas, viram `payment: null` (respondidos com 200 e ignorados).
 */
export function createStripeEventParser(webhookSecret: string): PaymentEventParser {
  // A verificação da assinatura não chama a API: a chave aqui não é usada.
  const stripe = new Stripe('sk_test_webhook_parser')
  return {
    parse({ rawBody, signature }) {
      let event: Stripe.Event
      try {
        event = stripe.webhooks.constructEvent(rawBody, signature ?? '', webhookSecret)
      } catch {
        return fail('INVALID_SIGNATURE')
      }

      const base = { providerEventId: event.id, type: event.type }
      if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.expired') {
        return ok({ ...base, payment: null })
      }
      const session = sessionSchema.safeParse(event.data.object)
      const paymentId = session.success ? session.data.metadata?.paymentId : undefined
      if (!session.success || !paymentId) return ok({ ...base, payment: null })

      if (event.type === 'checkout.session.expired') {
        return ok({ ...base, payment: { kind: 'expired', paymentId, providerPaymentId: null } })
      }
      // Cartão é síncrono: concluída e paga. Outros meios (assíncronos) ficam para outro evento.
      if (session.data.payment_status !== 'paid') return ok({ ...base, payment: null })
      const intent = session.data.payment_intent
      const providerPaymentId = typeof intent === 'string' ? intent : (intent?.id ?? null)
      return ok({ ...base, payment: { kind: 'succeeded', paymentId, providerPaymentId } })
    },
  }
}
