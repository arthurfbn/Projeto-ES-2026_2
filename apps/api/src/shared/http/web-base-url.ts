import type { FastifyRequest } from 'fastify'

/**
 * Endereço da web de onde a pessoa veio, para o pagamento voltar para lá (develop, produção ou
 * preview). O `Origin` já passou pela checagem de origem (ADR-0006); sem ele, o host acessado.
 */
export function webBaseUrl(request: FastifyRequest): string {
  const origin = request.headers.origin
  if (origin) return origin
  const host = request.headers['x-forwarded-host'] ?? request.headers.host
  const proto = request.headers['x-forwarded-proto'] ?? request.protocol
  return `${String(proto).split(',')[0]}://${String(host).split(',')[0]}`
}
