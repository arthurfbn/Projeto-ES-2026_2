<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import type { OnSitePaymentMethod, ScheduleAppointment } from '@shavey/contracts'
import { ApiError } from '@/lib/http'
import { formatCents, parseMoneyToCents } from '@/lib/money'
import { useAttendance } from '../queries'

/**
 * Ações do barbeiro do agendamento ou do gerente (spec 003, R13, R14): iniciar e não compareceu
 * quando confirmado; concluir quando em atendimento, registrando o pagamento no local com gorjeta.
 * Os horários (15 min antes, depois do início) são conferidos pela API.
 */
const props = defineProps<{ appointment: ScheduleAppointment }>()

const attendance = useAttendance(() => props.appointment.id)
const completing = ref(false)
const method = ref<OnSitePaymentMethod | null>(null)
const tip = ref('')
const tipId = useId()

const methods: { value: OnSitePaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Dinheiro' },
  { value: 'card', label: 'Cartão' },
  { value: 'pix', label: 'Pix' },
]

const onSite = computed(() => props.appointment.paymentMethod === 'on_site')
const tipCents = computed(() => (tip.value.trim() ? parseMoneyToCents(tip.value) : 0))
const tipValid = computed(() => Number.isInteger(tipCents.value) && tipCents.value >= 0)
const errorMessage = computed(() => {
  const error = attendance.error.value
  if (!error) return null
  return error instanceof ApiError && error.error?.message ? error.error.message : 'Não foi possível salvar. Tente de novo.'
})

function run(action: 'start' | 'no-show') {
  attendance.mutate({ action })
}

function complete() {
  if (!onSite.value) {
    attendance.mutate({ action: 'complete' })
    return
  }
  if (!tipValid.value) return
  attendance.mutate({
    action: 'complete',
    body: { ...(method.value ? { method: method.value } : {}), tipCents: tipCents.value },
  })
}
</script>

<template>
  <div
    v-if="appointment.status === 'confirmed' || appointment.status === 'in_progress'"
    class="flex flex-col gap-3 border-t pt-3"
  >
    <div
      v-if="appointment.status === 'confirmed'"
      class="flex flex-wrap gap-2"
    >
      <button
        type="button"
        class="h-11 rounded-md bg-primary px-4 font-display font-extrabold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
        :disabled="attendance.isPending.value"
        @click="run('start')"
      >
        Iniciar
      </button>
      <button
        type="button"
        class="h-11 rounded-md border px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
        :disabled="attendance.isPending.value"
        @click="run('no-show')"
      >
        Não compareceu
      </button>
    </div>

    <template v-else>
      <button
        v-if="!completing"
        type="button"
        class="h-11 self-start rounded-md bg-primary px-4 font-display font-extrabold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        @click="onSite ? (completing = true) : complete()"
      >
        Concluir
      </button>
      <form
        v-else
        class="flex flex-col gap-3"
        :aria-label="`Concluir ${appointment.service.name}`"
        @submit.prevent="complete"
      >
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 font-semibold">
            Forma de pagamento
          </legend>
          <div class="flex flex-wrap gap-2">
            <label
              v-for="option in methods"
              :key="option.value"
              class="flex items-center gap-2 rounded-md border px-3 py-2"
            >
              <input
                v-model="method"
                type="radio"
                :value="option.value"
              >
              {{ option.label }}
            </label>
          </div>
        </fieldset>
        <label
          :for="tipId"
          class="flex flex-col gap-1"
        >
          <span class="font-semibold">Gorjeta (opcional)</span>
          <input
            :id="tipId"
            v-model="tip"
            inputmode="decimal"
            placeholder="0,00"
            class="h-11 w-40 rounded-md border border-input bg-card px-3 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            :aria-invalid="!tipValid"
          >
        </label>
        <p
          class="tabular-nums"
          data-testid="completion-total"
        >
          Serviço {{ formatCents(appointment.priceCents) }}
          <template v-if="tipValid && tipCents > 0">
            + gorjeta {{ formatCents(tipCents) }} = {{ formatCents(appointment.priceCents + tipCents) }}
          </template>
        </p>
        <button
          type="submit"
          class="h-11 self-start rounded-md bg-primary px-4 font-display font-extrabold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
          :disabled="attendance.isPending.value || !tipValid"
        >
          Confirmar conclusão
        </button>
      </form>
    </template>

    <p
      v-if="errorMessage"
      class="text-destructive"
      role="alert"
    >
      {{ errorMessage }}
    </p>
  </div>
</template>
