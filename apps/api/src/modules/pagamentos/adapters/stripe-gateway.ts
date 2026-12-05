import Stripe from 'stripe'

import type { CheckoutRequest, PaymentGateway } from '../app/ports'

/**
 * Adapters do Stripe (ADR-0007, ADR-0017): só aqui o SDK aparece. Sempre chaves de **teste**:
 * a configuração recusa `sk_live_` (skill pagamentos-stripe).
 */

/** Porta `PaymentGateway`: Checkout hospedado, em reais, com o preço e a gorjeta em linhas separadas. */
export function createStripeGateway(secretKey: string): PaymentGateway {
  const stripe = new Stripe(secretKey)
  return {
    provider: 'stripe',
    async createCheckout(request: CheckoutRequest) {
      const line = (name: string, unitAmount: number) => ({
        quantity: 1,
        price_data: { currency: 'brl', unit_amount: unitAmount, product_data: { name } },
      })
      const lineItems = [line(request.description, request.amountCents)]
      if (request.tipCents > 0) lineItems.push(line('Gorjeta', request.tipCents))

      const session = await stripe.checkout.sessions.create(
        {
          mode: 'payment',
          line_items: lineItems,
          metadata: { paymentId: request.paymentId },
          client_reference_id: request.paymentId,
          success_url: request.successUrl,
          cancel_url: request.cancelUrl,
          expires_at: Math.floor(request.expiresAt.getTime() / 1000),
        },
        { idempotencyKey: `checkout-${request.paymentId}` },
      )
      if (!session.url) throw new Error('Sessão de pagamento sem URL')
      return { providerSessionId: session.id, checkoutUrl: session.url }
    },

    async refund({ providerPaymentId, amountCents, idempotencyKey }) {
      await stripe.refunds.create({ payment_intent: providerPaymentId, amount: amountCents }, { idempotencyKey })
    },

    async expireCheckout(providerSessionId) {
      await stripe.checkout.sessions.expire(providerSessionId)
    },
  }
}

