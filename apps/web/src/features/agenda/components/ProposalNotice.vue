<script setup lang="ts">
import { computed } from 'vue'
import type { ScheduleAppointment, ScheduleRole } from '@shavey/contracts'
import { ApiError } from '@/lib/http'
import { formatTime, formatWeekdayDay } from '@/lib/dates'
import { useAnswerProposal } from '../queries'

/**
 * Proposta de remarcação pendente (spec 004, R15): o cliente aceita ou recusa; para quem atende,
 * só indica que está aguardando. Cai sozinha no horário original ou no proposto, o que vier primeiro.
 */
const props = defineProps<{ appointment: ScheduleAppointment; role?: ScheduleRole }>()
const answer = useAnswerProposal(() => props.appointment.id)

const when = computed(() =>
  props.appointment.proposal
    ? `${formatWeekdayDay(props.appointment.proposal.startsAt)} às ${formatTime(props.appointment.proposal.startsAt)}`
    : '',
)
/** Prazo para responder: o horário original ou o proposto, o que vier primeiro. */
const deadline = computed(() => {
  const proposal = props.appointment.proposal
  if (!proposal) return ''
  const first = Date.parse(proposal.startsAt) < Date.parse(props.appointment.startsAt) ? proposal.startsAt : props.appointment.startsAt
  return `${formatWeekdayDay(first)} às ${formatTime(first)}`
})
const errorMessage = computed(() => {
  const error = answer.error.value
  if (!error) return null
  return error instanceof ApiError && error.error?.message ? error.error.message : 'Não foi possível responder. Tente de novo.'
})
</script>

<template>
  <div
    v-if="appointment.proposal"
    class="flex flex-col gap-2 rounded-md border border-accent p-3"
    data-testid="reschedule-proposal"
  >
    <template v-if="role === 'client'">
      <p>O barbeiro propôs mudar para <strong>{{ when }}</strong>. O horário atual vale até você responder. Responda até <strong>{{ deadline }}</strong>.</p>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="h-11 rounded-md bg-primary px-4 font-display font-extrabold text-primary-foreground disabled:opacity-60"
          :disabled="answer.isPending.value"
          @click="answer.mutate(true)"
        >
          Aceitar
        </button>
        <button
          type="button"
          class="h-11 rounded-md border px-4 font-semibold disabled:opacity-60"
          :disabled="answer.isPending.value"
          @click="answer.mutate(false)"
        >
          Recusar
        </button>
      </div>
    </template>
    <p v-else>
      Remarcação proposta para <strong>{{ when }}</strong>, aguardando o cliente.
    </p>
    <p
      v-if="errorMessage"
      class="text-destructive"
      role="alert"
    >
      {{ errorMessage }}
    </p>
  </div>
</template>
