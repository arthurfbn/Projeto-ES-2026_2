import { z } from 'zod'
import { emailSchema } from './auth'

/**
 * Convite para entrar na barbearia como barbeiro (vínculo) ou gerente (spec 001, R10–R14; ADR-0018),
 * ou para uma diária (spec 004, R17, R18; ADR-0026), que tem rota de criação própria.
 */

export const INVITATION_KINDS = ['barber', 'manager'] as const
export const invitationKindSchema = z.enum(INVITATION_KINDS, 'Escolha barbeiro ou gerente.')
/** Tipo de um convite existente (listas e aceite). */
export const anyInvitationKindSchema = z.enum(['barber', 'manager', 'gig'])

const minuteOfDaySchema = z.number().int().min(0).max(1440)

/** POST /barbershops/:barbershopId/gig-invitations (R17): data, período e regra do catálogo. */
export const createGigInvitationRequestSchema = z
  .object({
    email: emailSchema,
    date: z.iso.date('Informe a data da diária.'),
    startMinute: minuteOfDaySchema,
    endMinute: minuteOfDaySchema,
    commissionRuleId: z.uuid('Escolha a regra de comissão.'),
  })
  .strict()

/** A diária como as listas mostram: data (AAAA-MM-DD), minutos do dia e o nome da regra proposta. */
export const gigTermsSchema = z.object({
  date: z.iso.date(),
  startMinute: z.number().int(),
  endMinute: z.number().int(),
  ruleName: z.string(),
})

/** POST /barbershops/:barbershopId/invitations. `isExclusive` só vale para convite de barbeiro. */
export const createInvitationRequestSchema = z
  .object({
    email: emailSchema,
    kind: invitationKindSchema,
    isExclusive: z.boolean().default(false),
  })
  .strict()

export const invitationStatusSchema = z.enum(['pending', 'accepted', 'declined', 'canceled', 'expired'])

/** Resposta 201 do convite criado, para o gerente. */
export const sentInvitationResponseSchema = z.object({
  invitation: z.object({
    id: z.uuid(),
    kind: anyInvitationKindSchema,
    isExclusive: z.boolean(),
    status: invitationStatusSchema,
    expiresAt: z.iso.datetime(),
  }),
})

export const receivedInvitationSchema = z.object({
  id: z.uuid(),
  barbershopId: z.uuid(),
  barbershopName: z.string(),
  kind: anyInvitationKindSchema,
  isExclusive: z.boolean(),
  expiresAt: z.iso.datetime(),
  /** Só no convite de diária. */
  gig: gigTermsSchema.nullable(),
})

/** GET /invitations: convites pendentes recebidos por quem está logado. */
export const receivedInvitationListResponseSchema = z.object({ invitations: z.array(receivedInvitationSchema) })

/**
 * POST /invitations/:invitationId/accept. `confirmLeave`: o convidado confirma sair das outras
 * barbearias ao aceitar um convite exclusivo (R14c). `closeConflicts`: no convite de diária, fecha a
 * agenda nas outras barbearias onde ela cruza o período (R18). Corpo vazio vale como `false`.
 */
export const acceptInvitationRequestSchema = z
  .object({ confirmLeave: z.boolean().default(false), closeConflicts: z.boolean().default(false) })
  .strict()

const intervalSchema = z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime() })

/** GET /invitations/:invitationId/conflicts (R18): o que a diária atropela em cada outra barbearia. */
export const gigConflictsResponseSchema = z.object({
  conflicts: z.array(
    z.object({
      barbershopId: z.uuid(),
      barbershopName: z.string(),
      /** Trechos que serão fechados. */
      intervals: z.array(intervalSchema),
      /** Agendamentos que serão cancelados (100% de reembolso). */
      appointments: z.array(intervalSchema.extend({ id: z.uuid() })),
    }),
  ),
})

/** Resposta do aceite: onde o convidado passou a ter o perfil. */
export const acceptInvitationResponseSchema = z.object({
  barbershopId: z.uuid(),
  kind: anyInvitationKindSchema,
})

/** 409 do aceite exclusivo sem confirmação (R14c): de quais barbearias o barbeiro sairia. */
export const leaveConfirmationErrorSchema = z.object({
  error: z.literal('LEAVE_CONFIRMATION_REQUIRED'),
  message: z.string(),
  barbershops: z.array(z.object({ id: z.uuid(), name: z.string() })),
})

/** GET /barbershops/:barbershopId/invitations: convites pendentes enviados (visão do gerente). */
export const sentInvitationListResponseSchema = z.object({
  invitations: z.array(
    z.object({
      id: z.uuid(),
      invitee: z.object({ name: z.string() }),
      kind: anyInvitationKindSchema,
      isExclusive: z.boolean(),
      expiresAt: z.iso.datetime(),
      gig: gigTermsSchema.nullable(),
    }),
  ),
})

export const invitationErrorMessages = {
  USER_NOT_FOUND: 'Usuário não encontrado. Peça para a pessoa criar a conta no Shavey antes.',
  ALREADY_INVITED: 'Esta pessoa já tem um convite pendente deste tipo aqui.',
  ALREADY_MANAGER: 'Esta pessoa já é gerente desta barbearia.',
  ALREADY_BARBER: 'Esta pessoa já tem vínculo de barbeiro ativo aqui.',
  INACTIVE_MEMBERSHIP: 'Esta pessoa já tem vínculo (inativo) aqui. Reative o vínculo em Equipe.',
  INVITATION_NOT_FOUND: 'Convite não encontrado.',
  INVITATION_NOT_PENDING: 'Este convite não está mais pendente.',
  INVITATION_EXPIRED: 'Este convite expirou. Peça um novo convite ao gerente.',
  EXCLUSIVE_MEMBERSHIP_ELSEWHERE:
    'Você tem vínculo exclusivo com outra barbearia, então não pode aceitar vínculo aqui.',
  LEAVE_CONFIRMATION_REQUIRED: 'Este vínculo é exclusivo: para aceitar, você sai das outras barbearias.',
  INVALID_GIG_PERIOD: 'Período inválido: início antes do fim, no mesmo dia, de 15 em 15 minutos.',
  GIG_IN_PAST: 'A diária precisa começar no futuro.',
  RULE_NOT_FOUND: 'Regra de comissão não encontrada nesta barbearia.',
  RULE_NOT_ON_WEEKDAY: 'Esta regra de comissão não vale neste dia da semana.',
  GIG_CONFLICTS: 'A diária cruza a sua agenda em outra barbearia. Feche a agenda lá para aceitar.',
  OVERLAPPING_AVAILABILITY: 'Você já tem disponibilidade nesse período. Confira a sua agenda e tente de novo.',
  GIG_UNAVAILABLE: 'Diária indisponível no momento.',
} as const

export type CreateInvitationRequest = z.input<typeof createInvitationRequestSchema>
export type InvitationKind = z.infer<typeof invitationKindSchema>
export type AnyInvitationKind = z.infer<typeof anyInvitationKindSchema>
export type CreateGigInvitationRequest = z.input<typeof createGigInvitationRequestSchema>
export type GigTerms = z.infer<typeof gigTermsSchema>
export type GigConflictsResponse = z.infer<typeof gigConflictsResponseSchema>
export type GigConflict = GigConflictsResponse['conflicts'][number]
export type SentInvitationResponse = z.infer<typeof sentInvitationResponseSchema>
export type ReceivedInvitation = z.infer<typeof receivedInvitationSchema>
export type ReceivedInvitationListResponse = z.infer<typeof receivedInvitationListResponseSchema>
export type AcceptInvitationResponse = z.infer<typeof acceptInvitationResponseSchema>
export type AcceptInvitationRequest = z.input<typeof acceptInvitationRequestSchema>
export type LeaveConfirmationError = z.infer<typeof leaveConfirmationErrorSchema>
export type SentInvitationListResponse = z.infer<typeof sentInvitationListResponseSchema>
export type SentInvitation = SentInvitationListResponse['invitations'][number]
