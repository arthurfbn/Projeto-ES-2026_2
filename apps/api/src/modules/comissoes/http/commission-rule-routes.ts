import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import {
  commissionErrorMessages,
  createCommissionRuleRequestSchema,
  endCommissionRuleRequestSchema,
  type CommissionRule,
  type CommissionRuleListResponse,
  type CommissionRuleResponse,
} from '@shavey/contracts'
import { parseBodyOrReply } from '../../../shared/http/validation'
import type { CommissionPorts } from '../app/ports'
import { createRule, deleteRule, endRule, listOwnRules, listRules, type RuleView } from '../app/rules'

type ErrorCode = keyof typeof commissionErrorMessages

const scopeParams = z.object({ barbershopId: z.uuid(), membershipId: z.uuid() })
const ruleParams = scopeParams.extend({ ruleId: z.uuid() })
const ownParams = z.object({ membershipId: z.uuid() })

/** Erros que pertencem a um campo do formulário (aparecem no campo, não no topo). */
const fieldOf: Partial<Record<ErrorCode, string>> = {
  INVALID_PERCENTAGE: 'percentageBp',
  INVALID_FIXED_AMOUNT: 'fixedCents',
  INVALID_TIERS: 'tiers',
  START_IN_PAST: 'validFrom',
  INVALID_VALIDITY: 'validUntil',
  END_IN_PAST: 'validUntil',
  CANNOT_EXTEND: 'validUntil',
  SERVICE_NOT_FOUND: 'serviceId',
}

function sendError(reply: FastifyReply, error: ErrorCode) {
  const message = commissionErrorMessages[error]
  const field = fieldOf[error]
  if (error.endsWith('NOT_FOUND') && error !== 'SERVICE_NOT_FOUND') return reply.code(404).send({ error, message })
  if (error === 'OVERLAPPING_RULE' || error === 'RULE_ENDED' || error === 'RULE_ALREADY_STARTED') {
    return reply.code(409).send({ error, message })
  }
  return reply.code(400).send({ error, message, fields: field ? { [field]: message } : undefined })
}

const toBody = (view: RuleView): CommissionRule => view

/**
 * Só gerente da barbearia da rota (skill seguranca-authz): 401 sem sessão, 404 para id malformado,
 * 403 para quem não é gerente dela. Devolve os ids validados, ou null depois de já ter respondido.
 */
async function authorizeManager<T extends { barbershopId: string }>(
  ports: CommissionPorts,
  schema: z.ZodType<T>,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<T | null> {
  if (!request.user) {
    await reply.code(401).send({ error: 'UNAUTHENTICATED' })
    return null
  }
  const params = schema.safeParse(request.params)
  if (!params.success) {
    await sendError(reply, 'MEMBERSHIP_NOT_FOUND')
    return null
  }
  if (!(await ports.catalog.isManager({ barbershopId: params.data.barbershopId, userId: request.user.id }))) {
    await reply.code(403).send({ error: 'NOT_A_MANAGER', message: 'Só gerentes desta barbearia mexem nas comissões.' })
    return null
  }
  return params.data
}

/** R18: regras de comissão do vínculo. Gerente cria, encerra e exclui; o barbeiro só vê as dele. */
export function registerCommissionRuleRoutes(
  app: FastifyInstance,
  ports: CommissionPorts,
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }
  const base = '/barbershops/:barbershopId/memberships/:membershipId/commission-rules'

  app.get(base, auth, async (request, reply) => {
    const scope = await authorizeManager(ports, scopeParams, request, reply)
    if (!scope) return reply
    const result = await listRules(ports, scope)
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionRuleListResponse = { rules: result.value.map(toBody) }
    return reply.send(body)
  })

  app.post(base, auth, async (request, reply) => {
    const scope = await authorizeManager(ports, scopeParams, request, reply)
    if (!scope) return reply
    const input = parseBodyOrReply(createCommissionRuleRequestSchema, request.body, reply)
    if (!input) return reply

    const { serviceId, validFrom, validUntil, ...terms } = input
    const result = await createRule(ports, { ...scope, terms, serviceId, validFrom, validUntil })
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionRuleResponse = { rule: toBody(result.value) }
    return reply.code(201).send(body)
  })

  app.post(`${base}/:ruleId/end`, auth, async (request, reply) => {
    const target = await authorizeManager(ports, ruleParams, request, reply)
    if (!target) return reply
    const input = parseBodyOrReply(endCommissionRuleRequestSchema, request.body, reply)
    if (!input) return reply

    const result = await endRule(ports, { ...target, validUntil: input.validUntil })
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionRuleResponse = { rule: toBody(result.value) }
    return reply.send(body)
  })

  app.delete(`${base}/:ruleId`, auth, async (request, reply) => {
    const target = await authorizeManager(ports, ruleParams, request, reply)
    if (!target) return reply
    const result = await deleteRule(ports, target)
    if (!result.ok) return sendError(reply, result.error)
    return reply.code(204).send()
  })

  // Página do vínculo: só o próprio barbeiro; para os demais (inclusive o gerente), 404.
  app.get('/memberships/:membershipId/commission-rules', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = ownParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'MEMBERSHIP_NOT_FOUND')
    const result = await listOwnRules(ports, { membershipId: params.data.membershipId, userId: request.user.id })
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionRuleListResponse = { rules: result.value.map(toBody) }
    return reply.send(body)
  })
}
