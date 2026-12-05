<script setup lang="ts">
import { reactive, ref } from 'vue'
import type { OnSitePaymentMethod } from '@shavey/contracts'
import { formErrorsFrom } from '@/features/conta/form-errors'
import { formatDayMonth, formatTime } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import { useChargeDisputes, useDisputeDecision } from '../queries'

/**
 * Contestações abertas da barbearia (spec 004, R12), para o gerente decidir: aceitar registra o
 * pagamento no local com a forma informada e quita a cobrança (o cliente volta a agendar); recusar
 * mantém a cobrança em aberto.
 */
const props = defineProps<{ barbershopId: string }>()
const { data, isPending, isError, refetch } = useChargeDisputes(() => props.barbershopId)
const decision = useDisputeDecision(() => props.barbershopId)

/** Forma escolhida por contestação (padrão: dinheiro). */
const methods = reactive<Record<string, OnSitePaymentMethod>>({})
const feedback = ref<{ kind: 'ok' | 'error'; message: string } | null>(null)

const methodOptions: { value: OnSitePaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Dinheiro' },
  { value: 'card', label: 'Cartão' },
  { value: 'pix', label: 'Pix' },
]

async function decide(disputeId: string, action: 'accept' | 'reject') {
  feedback.value = null
  try {
    if (action === 'accept') {
      await decision.mutateAsync({ disputeId, action, body: { method: methods[disputeId] ?? 'cash' } })
      feedback.value = { kind: 'ok', message: 'Contestação aceita: pagamento registrado e cobrança quitada.' }
    } else {
      await decision.mutateAsync({ disputeId, action })
      feedback.value = { kind: 'ok', message: 'Contestação recusada: a cobrança continua em aberto.' }
    }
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
    aria-labelledby="disputes-title"
  >
    <h2
      id="disputes-title"
      class="font-display text-xl font-extrabold"
    >
      Contestações
    </h2>
    <div
      v-if="isPending"
      class="h-16 animate-pulse rounded-md bg-muted"
      aria-label="Carregando as contestações"
    />
    <div
      v-else-if="isError || !data"
      class="flex flex-col gap-2"
    >
      <p>Não foi possível carregar as contestações.</p>
      <button
        type="button"
        :class="[smallButton, 'self-start']"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </div>
    <p
      v-else-if="!data.disputes.length"
      class="text-muted-foreground"
    >
      Nenhuma contestação para decidir.
    </p>
    <ul
      v-else
      class="flex flex-col divide-y divide-border"
    >
      <li
        v-for="item in data.disputes"
        :key="item.id"
        class="flex flex-col gap-2 py-3"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <span class="flex flex-col">
            <span class="font-semibold">{{ item.client.name }}</span>
            <span
              v-if="item.charge.appointment"
              class="text-sm text-muted-foreground"
            >
              {{ item.charge.appointment.serviceName }} · {{ formatDayMonth(item.charge.appointment.startsAt) }} às
              {{ formatTime(item.charge.appointment.startsAt) }}
            </span>
          </span>
          <span class="font-semibold tabular-nums">{{ formatCents(item.charge.amountCents) }}</span>
        </div>
        <p
          v-if="item.note"
          class="text-sm"
        >
          “{{ item.note }}”
        </p>
        <div class="flex flex-wrap items-end gap-2">
          <label class="flex flex-col gap-1 text-sm font-semibold">
            Pago em
            <select
              v-model="methods[item.id]"
              class="h-9 rounded-md border border-input bg-card px-2 font-normal focus-visible:outline-2 focus-visible:outline-ring"
            >
              <option
                v-for="method in methodOptions"
                :key="method.value"
                :value="method.value"
              >
                {{ method.label }}
              </option>
            </select>
          </label>
          <button
            type="button"
            :class="smallButton"
            :disabled="decision.isPending.value"
            @click="decide(item.id, 'accept')"
          >
            Aceitar
          </button>
          <button
            type="button"
            :class="smallButton"
            :disabled="decision.isPending.value"
            @click="decide(item.id, 'reject')"
          >
            Recusar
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
