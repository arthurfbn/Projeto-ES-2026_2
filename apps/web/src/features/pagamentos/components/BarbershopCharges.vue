<script setup lang="ts">
import { ref, useId } from 'vue'
import type { OnSitePaymentMethod, OutstandingChargeReason } from '@shavey/contracts'
import { formErrorsFrom } from '@/features/conta/form-errors'
import { formatDayMonth, formatTime } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import { useBarbershopCharges, useBlockMutations, useSettleCharge } from '../queries'

/**
 * Cobranças em aberto da barbearia (spec 004, R9): o gerente vê todas; o barbeiro, as dos
 * atendimentos dele. Quem recebeu no local registra a quitação com a forma de pagamento.
 */
const props = defineProps<{
  barbershopId: string
  /** R10: o gerente bloqueia na barbearia; o barbeiro, só para ele. */
  as: 'manager' | 'barber'
}>()

const { data, isPending, isError, refetch } = useBarbershopCharges(() => props.barbershopId)
const settle = useSettleCharge(() => props.barbershopId)
const { block } = useBlockMutations(() => props.barbershopId)

async function blockClient(chargeId: string, clientName: string) {
  feedback.value = null
  try {
    await block.mutateAsync({ chargeId, scope: props.as === 'manager' ? 'barbershop' : 'barber' })
    feedback.value = { kind: 'ok', message: `${clientName} bloqueado.` }
  } catch (failure) {
    feedback.value = { kind: 'error', message: formErrorsFrom(failure).general ?? 'Não deu certo. Tente de novo.' }
  }
}

const settling = ref<{ chargeId: string; method: OnSitePaymentMethod } | null>(null)
const feedback = ref<{ kind: 'ok' | 'error'; message: string } | null>(null)
const methodId = useId()

const methods: { value: OnSitePaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Dinheiro' },
  { value: 'card', label: 'Cartão' },
  { value: 'pix', label: 'Pix' },
]
const reasonLabel: Record<OutstandingChargeReason, string> = {
  late_cancellation: 'Cancelamento tardio',
  no_show: 'Não compareceu',
}

async function confirm() {
  if (!settling.value) return
  feedback.value = null
  try {
    await settle.mutateAsync(settling.value)
    settling.value = null
    feedback.value = { kind: 'ok', message: 'Cobrança quitada.' }
  } catch (failure) {
    feedback.value = { kind: 'error', message: formErrorsFrom(failure).general ?? 'Não deu certo. Tente de novo.' }
  }
}

const smallButton =
  'h-9 rounded-md border border-input px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60'
</script>

<template>
  <section
    class="flex flex-col gap-3 rounded-xl border bg-card p-5"
    aria-labelledby="shop-charges-title"
  >
    <h2
      id="shop-charges-title"
      class="font-display text-xl font-extrabold"
    >
      Cobranças em aberto
    </h2>
    <div
      v-if="isPending"
      class="h-16 animate-pulse rounded-md bg-muted"
      aria-label="Carregando as cobranças"
    />
    <div
      v-else-if="isError || !data"
      class="flex flex-col gap-2"
    >
      <p>Não foi possível carregar as cobranças.</p>
      <button
        type="button"
        :class="[smallButton, 'self-start']"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </div>
    <p
      v-else-if="!data.charges.length"
      class="text-muted-foreground"
    >
      Nenhuma cobrança em aberto.
    </p>
    <ul
      v-else
      class="flex flex-col divide-y divide-border"
    >
      <li
        v-for="charge in data.charges"
        :key="charge.id"
        class="flex flex-col gap-2 py-3"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <span class="flex flex-col">
            <span class="font-semibold">{{ charge.clientName }}</span>
            <span
              v-if="charge.appointment"
              class="text-sm text-muted-foreground"
            >
              {{ charge.appointment.serviceName }} · {{ formatDayMonth(charge.appointment.startsAt) }} às
              {{ formatTime(charge.appointment.startsAt) }}
            </span>
            <span class="text-sm">{{ reasonLabel[charge.reason] }}</span>
          </span>
          <span class="font-semibold tabular-nums">{{ formatCents(charge.amountCents) }}</span>
        </div>
        <div
          v-if="settling?.chargeId === charge.id"
          class="flex flex-wrap items-end gap-2"
        >
          <div class="flex flex-col gap-1">
            <label
              :for="methodId"
              class="text-sm font-semibold"
            >Recebido em</label>
            <select
              :id="methodId"
              v-model="settling.method"
              class="h-9 rounded-md border border-input bg-card px-2 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <option
                v-for="method in methods"
                :key="method.value"
                :value="method.value"
              >
                {{ method.label }}
              </option>
            </select>
          </div>
          <button
            type="button"
            :class="smallButton"
            :disabled="settle.isPending.value"
            @click="confirm"
          >
            Confirmar
          </button>
          <button
            type="button"
            :class="smallButton"
            @click="settling = null"
          >
            Cancelar
          </button>
        </div>
        <div
          v-else
          class="flex flex-wrap gap-2"
        >
          <button
            type="button"
            :class="smallButton"
            @click="settling = { chargeId: charge.id, method: 'cash' }"
          >
            Registrar quitação
          </button>
          <button
            type="button"
            :class="smallButton"
            :disabled="block.isPending.value"
            @click="blockClient(charge.id, charge.clientName)"
          >
            {{ as === 'manager' ? 'Bloquear na barbearia' : 'Bloquear para mim' }}
          </button>
        </div>
      </li>
    </ul>
    <p
      v-if="feedback"
      :role="feedback.kind === 'ok' ? 'status' : 'alert'"
      class="text-sm"
      :class="feedback.kind === 'ok' ? 'font-semibold' : 'text-destructive'"
    >
      {{ feedback.message }}
    </p>
  </section>
</template>
