<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Cancellation, ScheduleAppointment } from '@shavey/contracts'
import { ApiError } from '@/lib/http'
import { formatCents } from '@/lib/money'
import { useCancelAppointment, useCancellationPreview } from '../queries'

/**
 * Cancelar (spec 004, R1–R4): antes de confirmar, mostra pela política quanto o cliente recupera
 * ou quanto fica retido. Texto sóbrio: é sobre dinheiro (design-system.md, Voz).
 */
const props = defineProps<{ appointment: ScheduleAppointment }>()

/** R1: só pendente ou confirmado, antes do horário. A autoridade é a API. */
const cancellable = computed(
  () =>
    (props.appointment.status === 'pending' || props.appointment.status === 'confirmed') &&
    Date.parse(props.appointment.startsAt) > Date.now(),
)
const confirming = ref(false)
const preview = useCancellationPreview(() => props.appointment.id, confirming)
const cancel = useCancelAppointment(() => props.appointment.id)

function consequence(plan: Cancellation): string {
  if (plan.cancelledBy !== 'client') return 'O cliente recupera 100% do valor.'
  if (plan.retainedCents === 0) return 'Cancelamento sem custo.'
  const kept = formatCents(plan.retainedCents)
  if (plan.paymentMethod === 'on_site') {
    return `Cancelando agora, fica uma cobrança em aberto de ${kept} (${100 - plan.refundablePercentage}% do valor).`
  }
  return `Cancelando agora, você recupera ${plan.refundablePercentage}% (${formatCents(plan.refundableCents)}) do valor do serviço.`
}

const errorMessage = computed(() => {
  const error = cancel.error.value ?? preview.error.value
  if (!error) return null
  return error instanceof ApiError && error.error?.message ? error.error.message : 'Não foi possível cancelar. Tente de novo.'
})
</script>

<template>
  <div
    v-if="cancellable"
    class="flex flex-col gap-2"
  >
    <button
      v-if="!confirming"
      type="button"
      class="h-11 self-start rounded-md border px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      @click="confirming = true"
    >
      Cancelar agendamento
    </button>

    <div
      v-else
      class="flex flex-col gap-3 rounded-md border p-3"
      role="group"
      :aria-label="`Cancelar ${appointment.service.name}`"
    >
      <div
        v-if="preview.isPending.value"
        class="h-10 animate-pulse rounded-md bg-muted"
        aria-label="Calculando o cancelamento"
      />
      <p
        v-else-if="preview.data.value"
        data-testid="cancellation-consequence"
      >
        {{ consequence(preview.data.value) }}
      </p>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="h-11 rounded-md bg-destructive px-4 font-semibold text-destructive-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
          :disabled="cancel.isPending.value || !preview.data.value"
          @click="cancel.mutate()"
        >
          Confirmar cancelamento
        </button>
        <button
          type="button"
          class="h-11 rounded-md border px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          @click="confirming = false"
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
