<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ScheduleAppointment } from '@shavey/contracts'
import { useSlots } from '@/features/barbearias/queries'
import { ApiError } from '@/lib/http'
import { formatTime, nextDays, todaySaoPaulo } from '@/lib/dates'
import { useChangeSchedule } from '../queries'

/**
 * Remarcar (spec 004, R14–R16): o cliente escolhe outro horário livre do mesmo barbeiro e serviço;
 * o barbeiro, no modo `proposal`, propõe um horário que o cliente aceita ou recusa.
 */
const props = defineProps<{ appointment: ScheduleAppointment; mode: 'client' | 'proposal' }>()

const open = ref(false)
const days = nextDays(todaySaoPaulo(), 14)
const date = ref(days[0]?.date ?? todaySaoPaulo())
const selected = ref<string | null>(null)

const slotsInput = computed(() =>
  open.value
    ? {
        barbershopId: props.appointment.barbershop.id,
        serviceId: props.appointment.service.id,
        membershipId: props.appointment.barber.membershipId,
        date: date.value,
      }
    : null,
)
const { data: slots, isPending } = useSlots(slotsInput)
const change = useChangeSchedule(() => props.appointment.id, props.mode === 'client' ? 'reschedule' : 'reschedule-proposal')

watch(date, () => {
  selected.value = null
})

const label = computed(() => (props.mode === 'client' ? 'Remarcar' : 'Propor novo horário'))
const confirmLabel = computed(() => (props.mode === 'client' ? 'Confirmar remarcação' : 'Enviar proposta'))
const errorMessage = computed(() => {
  const error = change.error.value
  if (!error) return null
  return error instanceof ApiError && error.error?.message ? error.error.message : 'Não foi possível salvar. Tente de novo.'
})

async function confirm() {
  if (!selected.value) return
  await change.mutateAsync(selected.value)
  open.value = false
  selected.value = null
}
</script>

<template>
  <div
    v-if="appointment.status === 'pending' || appointment.status === 'confirmed'"
    class="flex flex-col gap-2"
  >
    <button
      v-if="!open"
      type="button"
      class="h-11 self-start rounded-md border px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      @click="open = true"
    >
      {{ label }}
    </button>

    <div
      v-else
      class="flex flex-col gap-3 rounded-md border p-3"
      role="group"
      :aria-label="label"
    >
      <p
        v-if="mode === 'client'"
        class="text-sm text-muted-foreground"
      >
        Mesmo barbeiro, serviço e preço. Dá para remarcar até 1h antes do horário.
      </p>
      <p
        v-else
        class="text-sm text-muted-foreground"
      >
        O horário atual continua valendo até o cliente responder.
      </p>
      <ul
        class="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1"
        aria-label="Dias para remarcar"
      >
        <li
          v-for="day in days"
          :key="day.date"
          class="shrink-0"
        >
          <button
            type="button"
            :aria-pressed="date === day.date"
            class="h-10 rounded-full border px-4 text-sm font-semibold"
            :class="date === day.date ? 'border-accent bg-accent text-accent-foreground' : 'bg-card'"
            @click="date = day.date"
          >
            {{ day.label }}
          </button>
        </li>
      </ul>
      <div
        v-if="isPending"
        class="h-12 animate-pulse rounded-md bg-muted"
        aria-label="Carregando horários"
      />
      <p
        v-else-if="!slots?.slots.length"
        class="text-muted-foreground"
      >
        Sem horário livre neste dia.
      </p>
      <ul
        v-else
        class="grid grid-cols-4 gap-2"
        aria-label="Horários para remarcar"
      >
        <li
          v-for="slot in slots.slots"
          :key="slot.startsAt"
        >
          <button
            type="button"
            :aria-pressed="selected === slot.startsAt"
            class="h-10 w-full rounded-md border text-sm font-semibold tabular-nums"
            :class="selected === slot.startsAt ? 'border-accent bg-accent text-accent-foreground' : 'bg-card'"
            @click="selected = slot.startsAt"
          >
            {{ formatTime(slot.startsAt) }}
          </button>
        </li>
      </ul>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="h-11 rounded-md bg-primary px-4 font-display font-extrabold text-primary-foreground disabled:opacity-60"
          :disabled="!selected || change.isPending.value"
          @click="confirm"
        >
          {{ confirmLabel }}
        </button>
        <button
          type="button"
          class="h-11 rounded-md border px-4 font-semibold"
          @click="open = false"
        >
          Voltar
        </button>
      </div>
    </div>

    <p
      v-if="errorMessage"
      class="text-destructive"
      role="alert"
    >
      {{ errorMessage }}
    </p>
  </div>
</template>
