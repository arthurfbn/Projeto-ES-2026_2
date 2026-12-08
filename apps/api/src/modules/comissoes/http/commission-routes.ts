import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import {
  activateCommissionRuleRequestSchema,
  barberDashboardQuerySchema,
  dashboardErrorMessages,
  type BarberDashboardResponse,
  managerDashboardQuerySchema,
  type ManagerDashboardResponse,
  commissionEntriesQuerySchema,
  commissionErrorMessages,
  createCommissionRuleRequestSchema,
  endCommissionActivationRequestSchema,
  type CommissionActivationListResponse,
  type CommissionProposalListResponse,
  type CommissionActivationResponse,
  type CommissionActivationsResponse,
  type CommissionEntryListResponse,
  type CommissionRuleListResponse,
  type CommissionRuleResponse,
} from '@shavey/contracts'
import { parseBodyOrReply } from '../../../shared/http/validation'
import {
  activateRule,
  createRule,
  endActivation,
  listActivations,
  listCatalog,
  listOwnActivations,
  listOwnProposals,
  respondToProposal,
} from '../app/commissions'
import { barberDashboardOf, managerDashboardOf } from '../app/dashboard'
import { listEntries, listOwnEntries } from '../app/entries'
import type { CommissionPorts } from '../app/ports'

type ErrorCode = keyof typeof commissionErrorMessages

const shopParams = z.object({ barbershopId: z.uuid() })
const ruleParams = shopParams.extend({ ruleId: z.uuid() })
const membershipParams = shopParams.extend({ membershipId: z.uuid() })
const activationParams = shopParams.extend({ activationId: z.uuid() })
const ownParams = z.object({ membershipId: z.uuid() })
const proposalParams = z.object({ activationId: z.uuid() })

/** Erros que pertencem a um campo do formulário (aparecem no campo, não no topo). */
const fieldOf: Partial<Record<ErrorCode, string>> = {
  INVALID_NAME: 'name',
  INVALID_PERCENTAGE: 'percentageBp',
  INVALID_FIXED_AMOUNT: 'fixedCents',
  INVALID_TIERS: 'tiers',
  INVALID_DURATION: 'durationDays',
  INVALID_WEEKDAYS: 'weekdays',
  SERVICE_NOT_FOUND: 'serviceId',
  START_IN_PAST: 'startsOn',
  INVALID_VALIDITY: 'endsOn',
  END_IN_PAST: 'endsOn',
  CANNOT_EXTEND: 'endsOn',
  INVALID_MONTH: 'month',
}

const NOT_FOUND: ErrorCode[] = ['MEMBERSHIP_NOT_FOUND', 'RULE_NOT_FOUND', 'ACTIVATION_NOT_FOUND']
const CONFLICT: ErrorCode[] = ['ALREADY_ENDED', 'PROPOSAL_EXPIRED', 'NOT_PENDING']

function sendError(reply: FastifyReply, error: ErrorCode) {
  const message = commissionErrorMessages[error]
  if (NOT_FOUND.includes(error)) return reply.code(404).send({ error, message })
  if (CONFLICT.includes(error)) return reply.code(409).send({ error, message })
  const field = fieldOf[error]
  return reply.code(400).send({ error, message, fields: field ? { [field]: message } : undefined })
}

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
    await sendError(reply, 'RULE_NOT_FOUND')
    return null
  }
  if (!(await ports.catalog.isManager({ barbershopId: params.data.barbershopId, userId: request.user.id }))) {
    await reply.code(403).send({ error: 'NOT_A_MANAGER', message: 'Só gerentes desta barbearia mexem nas comissões.' })
    return null
  }
  return params.data
}

/** R18, R18a: catálogo de comissões da barbearia e ativações por barbeiro (ADR-0025). */
export function registerCommissionRoutes(
  app: FastifyInstance,
  ports: CommissionPorts,
  requireUser: preHandlerAsyncHookHandler,
): void {
  const auth = { preHandler: requireUser }
  const rules = '/barbershops/:barbershopId/commission-rules'

  app.get(rules, auth, async (request, reply) => {
    const scope = await authorizeManager(ports, shopParams, request, reply)
    if (!scope) return reply
    const body: CommissionRuleListResponse = { rules: await listCatalog(ports, scope.barbershopId) }
    return reply.send(body)
  })

  app.post(rules, auth, async (request, reply) => {
    const scope = await authorizeManager(ports, shopParams, request, reply)
    if (!scope) return reply
    const input = parseBodyOrReply(createCommissionRuleRequestSchema, request.body, reply)
    if (!input) return reply

    const { name, serviceId, durationDays, weekdays, ...terms } = input
    const result = await createRule(ports, { ...scope, name, serviceId, durationDays, weekdays, terms })
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionRuleResponse = { rule: result.value }
    return reply.code(201).send(body)
  })

  app.post(`${rules}/:ruleId/activations`, auth, async (request, reply) => {
    const scope = await authorizeManager(ports, ruleParams, request, reply)
    if (!scope) return reply
    const input = parseBodyOrReply(activateCommissionRuleRequestSchema, request.body, reply)
    if (!input) return reply

    const result = await activateRule(ports, { ...scope, ...input })
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionActivationsResponse = { activations: result.value }
    return reply.code(201).send(body)
  })

  app.get('/barbershops/:barbershopId/memberships/:membershipId/commission-activations', auth, async (request, reply) => {
    const scope = await authorizeManager(ports, membershipParams, request, reply)
    if (!scope) return reply
    const result = await listActivations(ports, scope)
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionActivationListResponse = { activations: result.value }
    return reply.send(body)
  })

  app.post('/barbershops/:barbershopId/commission-activations/:activationId/end', auth, async (request, reply) => {
    const scope = await authorizeManager(ports, activationParams, request, reply)
    if (!scope) return reply
    const input = parseBodyOrReply(endCommissionActivationRequestSchema, request.body, reply)
    if (!input) return reply

    const result = await endActivation(ports, { ...scope, endsOn: input.endsOn })
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionActivationResponse = { activation: result.value }
    return reply.send(body)
  })

  // R18c: propostas de comissão do próprio barbeiro, e a resposta.
  app.get('/me/commission-proposals', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const body: CommissionProposalListResponse = { proposals: await listOwnProposals(ports, request.user.id) }
    return reply.send(body)
  })

  for (const [answer, accept] of [
    ['accept', true],
    ['decline', false],
  ] as const) {
    app.post(`/me/commission-proposals/:activationId/${answer}`, auth, async (request, reply) => {
      if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
      const params = proposalParams.safeParse(request.params)
      if (!params.success) return sendError(reply, 'ACTIVATION_NOT_FOUND')
      const result = await respondToProposal(ports, { activationId: params.data.activationId, userId: request.user.id, accept })
      if (!result.ok) return sendError(reply, result.error)
      const body: CommissionActivationResponse = { activation: result.value }
      return reply.send(body)
    })
  }

  // R20: painel do barbeiro, só com os dados de quem pede.
  app.get('/me/dashboard', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const query = barberDashboardQuerySchema.safeParse(request.query)
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Filtro inválido.' })

    const result = await barberDashboardOf(ports, { userId: request.user.id, ...query.data })
    if (!result.ok) {
      const body = { error: result.error, message: dashboardErrorMessages[result.error] }
      return reply.code(result.error === 'BARBERSHOP_NOT_FOUND' ? 404 : 400).send(body)
    }
    const body: BarberDashboardResponse = result.value
    return reply.send(body)
  })

  // R21: painel do gerente: uma barbearia que ele gerencia, ou o geral.
  app.get('/me/manager-dashboard', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const query = managerDashboardQuerySchema.safeParse(request.query)
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', message: 'Filtro inválido.' })

    const result = await managerDashboardOf(ports, { userId: request.user.id, ...query.data })
    if (!result.ok) {
      const body = { error: result.error, message: dashboardErrorMessages[result.error] }
      return reply.code(result.error === 'NOT_A_MANAGER' ? 403 : 400).send(body)
    }
    const body: ManagerDashboardResponse = result.value
    return reply.send(body)
  })

  // R21: lançamentos do mês de um barbeiro (gerente, na Equipe).
  app.get('/barbershops/:barbershopId/memberships/:membershipId/commission-entries', auth, async (request, reply) => {
    const scope = await authorizeManager(ports, membershipParams, request, reply)
    if (!scope) return reply
    const query = commissionEntriesQuerySchema.safeParse(request.query)
    if (!query.success) return sendError(reply, 'INVALID_MONTH')

    const result = await listEntries(ports, { ...scope, month: query.data.month })
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionEntryListResponse = result.value
    return reply.send(body)
  })

  // R21: o barbeiro vê os próprios lançamentos na página do vínculo; para os demais, 404.
  app.get('/memberships/:membershipId/commission-entries', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = ownParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'MEMBERSHIP_NOT_FOUND')
    const query = commissionEntriesQuerySchema.safeParse(request.query)
    if (!query.success) return sendError(reply, 'INVALID_MONTH')

    const result = await listOwnEntries(ports, {
      membershipId: params.data.membershipId,
      userId: request.user.id,
      month: query.data.month,
    })
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionEntryListResponse = result.value
    return reply.send(body)
  })

  // Página do vínculo: só o próprio barbeiro; para os demais (inclusive o gerente), 404.
  app.get('/memberships/:membershipId/commission-activations', auth, async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'UNAUTHENTICATED' })
    const params = ownParams.safeParse(request.params)
    if (!params.success) return sendError(reply, 'MEMBERSHIP_NOT_FOUND')

    const result = await listOwnActivations(ports, { membershipId: params.data.membershipId, userId: request.user.id })
    if (!result.ok) return sendError(reply, result.error)
    const body: CommissionActivationListResponse = { activations: result.value }
    return reply.send(body)
  })
}
