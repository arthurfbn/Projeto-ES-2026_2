import { z } from 'zod'

/**
 * Remarcação (spec 004, R14–R16; ADR-0019). Rotas em /appointments/:appointmentId:
 * - POST /reschedule { startsAt } — o cliente remarca (até 1h antes);
 * - POST /reschedule-proposal { startsAt } — o barbeiro propõe;
 * - POST /reschedule-proposal/accept e /decline — o cliente responde.
 */

export const rescheduleRequestSchema = z
  .object({ startsAt: z.iso.datetime({ offset: true, message: 'Escolha o novo horário.' }) })
  .strict()

export const periodSchema = z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime() })

export const rescheduleResponseSchema = z.object({
  appointment: z.object({
    id: z.uuid(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    /** Proposta do barbeiro ainda pendente (o horário fica reservado). */
    proposal: periodSchema.nullable(),
  }),
})

export const rescheduleErrorMessages = {
  APPOINTMENT_NOT_FOUND: 'Agendamento não encontrado.',
  INVALID_STATUS: 'Este agendamento não pode mais ser remarcado.',
  TOO_LATE_TO_RESCHEDULE: 'Só dá para remarcar até 1h antes do horário.',
  ORIGINAL_TIME_PASSED: 'O horário original já passou.',
  SAME_SLOT: 'Escolha um horário diferente do atual.',
  SLOT_NOT_AVAILABLE: 'Esse horário não está livre. Escolha outro.',
  NO_PENDING_PROPOSAL: 'Não há proposta de remarcação pendente.',
} as const

export type RescheduleRequest = z.input<typeof rescheduleRequestSchema>
export type ReschedulePeriod = z.infer<typeof periodSchema>
export type RescheduleResponse = z.infer<typeof rescheduleResponseSchema>
