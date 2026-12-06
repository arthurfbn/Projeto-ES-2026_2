<script setup lang="ts">
import type { Review, ScheduleAppointment, ScheduleRole } from '@shavey/contracts'
import { formatTime } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import { statusLabel } from '../labels'
import AttendanceActions from './AttendanceActions.vue'
import CancelAction from './CancelAction.vue'
import ProposalNotice from './ProposalNotice.vue'
import RescheduleAction from './RescheduleAction.vue'
import ReviewPanel from './ReviewPanel.vue'

/**
 * Um agendamento na Agenda (R12) ou na agenda da barbearia (R15). Com `role`, mostra se a pessoa
 * marcou como cliente ou atende: por texto e ícone, não só por cor (acessibilidade).
 */
defineProps<{
  appointment: ScheduleAppointment
  role?: ScheduleRole
  /** Barbeiro do agendamento ou gerente: mostra iniciar, não compareceu e concluir (R13). */
  actionable?: boolean
  /** R19: avaliação do atendimento, na Agenda (ausente = a tela não trata avaliação). */
  review?: Review | null
}>()
</script>

<template>
  <article
    class="flex flex-col gap-2 rounded-xl border bg-card p-4"
    :class="role === 'barber' ? 'border-l-4 border-l-accent' : role === 'client' ? 'border-l-4 border-l-foreground' : ''"
  >
    <div class="flex items-start justify-between gap-3">
      <span class="font-display text-2xl font-extrabold tabular-nums">{{ formatTime(appointment.startsAt) }}</span>
      <span
        v-if="role"
        class="flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold"
        :data-role="role"
      >
        <svg
          viewBox="0 0 24 24"
          class="size-4"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <template v-if="role === 'barber'">
            <circle
              cx="6"
              cy="6"
              r="3"
            />
            <circle
              cx="6"
              cy="18"
              r="3"
            />
            <path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" />
          </template>
          <template v-else>
            <circle
              cx="12"
              cy="8"
              r="4"
            />
            <path d="M4 21a8 8 0 0 1 16 0" />
          </template>
        </svg>
        {{ role === 'barber' ? 'Atendendo' : 'Cliente' }}
      </span>
    </div>
    <p class="font-semibold">
      {{ appointment.service.name }} · {{ appointment.durationMinutes }} min
    </p>
    <p class="text-sm text-muted-foreground">
      <template v-if="role === 'client'">
        com {{ appointment.barber.name }} na {{ appointment.barbershop.name }}
      </template>
      <template v-else-if="role === 'barber'">
        {{ appointment.clientName }} na {{ appointment.barbershop.name }}
      </template>
      <template v-else>
        {{ appointment.clientName }} com {{ appointment.barber.name }}
      </template>
    </p>
    <p class="flex items-center justify-between gap-3 text-sm">
      <span>{{ statusLabel[appointment.status] }}</span>
      <span class="tabular-nums">
        {{ formatCents(appointment.priceCents) }} · {{ appointment.paymentMethod === 'on_site' ? 'no local' : 'online' }}
      </span>
    </p>
    <ProposalNotice
      :appointment="appointment"
      :role="role"
    />
    <AttendanceActions
      v-if="actionable"
      :appointment="appointment"
    />
    <RescheduleAction
      v-if="role === 'client' || (role === 'barber' && !appointment.proposal)"
      :appointment="appointment"
      :mode="role === 'client' ? 'client' : 'proposal'"
    />
    <CancelAction
      v-if="actionable || role === 'client'"
      :appointment="appointment"
    />
    <ReviewPanel
      v-if="role && review !== undefined && appointment.status === 'completed'"
      :appointment-id="appointment.id"
      :role="role"
      :review="review"
    />
  </article>
</template>
