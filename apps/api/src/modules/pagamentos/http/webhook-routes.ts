import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppointmentPaymentState, PaymentEventParser, PaymentPorts } from '../app/ports'
import { handlePaymentEvent } from '../app/webhook'

const paramsSchema = z.object({ provider: z.literal('stripe') })

/**
 * Webhook genérico do provedor (ADR-0007, ADR-0017): `POST /webhooks/payments/:provider`.
 * A assinatura é validada com o **corpo cru**, então este escopo lê o JSON como Buffer. Sem sessão
 * nem Origin (quem chama é o provedor): a proteção é a assinatura. Assinatura inválida → 400;
 * evento repetido ou que não nos interessa → 200 sem efeito.
 */
export async function registerWebhookRoutes(
  app: FastifyInstance,
  ports: PaymentPorts & { appointments: AppointmentPaymentState },
  parsers: { stripe: PaymentEventParser | null },
): Promise<void> {
  await app.register(async (scope) => {
    scope.removeContentTypeParser('application/json')
    scope.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => done(null, body))

    scope.post('/webhooks/payments/:provider', async (request, reply) => {
      const params = paramsSchema.safeParse(request.params)
      if (!params.success) return reply.code(404).send({ error: 'UNKNOWN_PROVIDER' })
      const parser = parsers[params.data.provider]
      if (!parser) return reply.code(503).send({ error: 'PAYMENT_UNAVAILABLE' })
      if (!Buffer.isBuffer(request.body)) return reply.code(400).send({ error: 'INVALID_BODY' })

      const signature = request.headers['stripe-signature']
      const parsed = parser.parse({
        rawBody: request.body,
        signature: Array.isArray(signature) ? signature[0] : signature,
      })
      // Nunca logar o payload do webhook (skill seguranca-authz): só o resultado.
      if (!parsed.ok) return reply.code(400).send({ error: parsed.error })

      const result = await handlePaymentEvent(ports, { provider: params.data.provider, event: parsed.value })
      request.log.info({ provider: params.data.provider, type: parsed.value.type, result }, 'webhook de pagamento')
      return reply.send({ received: true })
    })
  })
}
