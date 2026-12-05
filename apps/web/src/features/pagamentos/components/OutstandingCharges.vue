<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useRoute } from 'vue-router'
import type { OutstandingChargeReason } from '@shavey/contracts'
import { useMe } from '@/features/conta/queries'
import { formErrorsFrom } from '@/features/conta/form-errors'
import { formatDayMonth, formatTime } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import { goToExternal } from '@/lib/navigation'
import { useChargeCheckout, useOpenDispute, useOutstandingCharges } from '../queries'

/**
 * Cobranças em aberto do cliente (spec 004, R7–R9): o que ficou devido de um cancelamento tardio
 * sem pagamento ou de um não comparecimento. Enquanto houver alguma, ele não agenda (R8). Quita
 * online aqui ou no local com o barbeiro ou o gerente. Só aparece quando existe alguma.
 */
const { data: me } = useMe()
const route = useRoute()
/** Voltando do pagamento da cobrança: o webhook quita em segundos; a lista se atualiza sozinha. */
const processing = computed(() => route.query.quitacao === 'processando')
const { data } = useOutstandingCharges(() => Boolean(me.value), processing)
const checkout = useChargeCheckout()
const payError = ref<{ chargeId: string; message: string } | null>(null)

// Spec 004, R12: quem pagou no local e não teve o pagamento registrado contesta.
const dispute = useOpenDispute()
const contesting = ref<{ chargeId: string; note: string } | null>(null)
const disputeError = ref<{ chargeId: string; message: string } | null>(null)
const noteId = useId()

async function contest() {
  if (!contesting.value) return
  disputeError.value = null
  const { chargeId, note } = contesting.value
  try {
    await dispute.mutateAsync({ chargeId, note: note.trim() || null })
    contesting.value = null
  } catch (failure) {
    const { general, fields } = formErrorsFrom(failure)
    disputeError.value = { chargeId, message: fields.note ?? general ?? 'Não deu certo. Tente de novo.' }
  }
}

async function pay(chargeId: string) {
  payError.value = null
  try {
    goToExternal(await checkout.mutateAsync(chargeId))
  } catch (failure) {
    payError.value = { chargeId, message: formErrorsFrom(failure).general ?? 'Não deu certo. Tente de novo.' }
  }
}

const reasonLabel: Record<OutstandingChargeReason, string> = {
  late_cancellation: 'Cancelamento tardio',
  no_show: 'Não compareceu',
}
</script>

<template>
  <section
    v-if="data?.charges.length"
    class="flex flex-col gap-3 rounded-xl border border-destructive bg-card p-5"
    aria-labelledby="charges-title"
    data-testid="outstanding-charges"
  >
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h2
        id="charges-title"
        class="font-display text-xl font-extrabold"
      >
        Cobranças em aberto
      </h2>
      <span class="font-display text-xl font-extrabold tabular-nums">{{ formatCents(data.totalCents) }}</span>
    </div>
    <p class="text-sm">
      Enquanto houver cobrança em aberto, não dá para agendar. Quite online aqui ou no local, com o barbeiro ou o
      gerente.
    </p>
    <p
      v-if="processing"
      role="status"
      class="text-sm font-semibold"
    >
      Pagamento em processamento: a cobrança some daqui assim que for confirmada.
    </p>
    <ul class="flex flex-col divide-y divide-border">
      <li
        v-for="charge in data.charges"
        :key="charge.id"
        class="flex flex-col gap-2 py-3"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <span class="flex flex-col">
            <span class="font-semibold">{{ charge.barbershop.name }}</span>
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
        <p
          v-if="charge.dispute?.status === 'open'"
          class="text-sm font-semibold"
        >
          Contestação em análise: a barbearia vai conferir o pagamento.
        </p>
        <p
          v-else-if="charge.dispute?.status === 'rejected'"
          class="text-sm"
        >
          A barbearia recusou a contestação. Se você pagou, fale com ela ou conteste de novo.
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
            :disabled="checkout.isPending.value"
            @click="pay(charge.id)"
          >
            Pagar online
          </button>
          <button
            v-if="charge.dispute?.status !== 'open' && contesting?.chargeId !== charge.id"
            type="button"
            class="h-10 rounded-md border border-input px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            @click="contesting = { chargeId: charge.id, note: '' }"
          >
            Contestar
          </button>
        </div>
        <div
          v-if="contesting?.chargeId === charge.id"
          class="flex flex-col gap-2"
        >
          <label
            :for="noteId"
            class="text-sm font-semibold"
          >Já paguei no local (opcional: como e para quem)</label>
          <textarea
            :id="noteId"
            v-model="contesting.note"
            rows="2"
            maxlength="300"
            class="rounded-md border border-input bg-card p-3 text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          />
          <div class="flex gap-2">
            <button
              type="button"
              class="h-9 rounded-md border border-input px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
              :disabled="dispute.isPending.value"
              @click="contest"
            >
              Enviar contestação
            </button>
            <button
              type="button"
              class="h-9 rounded-md border border-input px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring"
              @click="contesting = null"
            >
              Cancelar
            </button>
          </div>
        </div>
        <p
          v-if="disputeError?.chargeId === charge.id"
          role="alert"
          class="text-sm text-destructive"
        >
          {{ disputeError.message }}
        </p>
        <p
          v-if="payError?.chargeId === charge.id"
          role="alert"
          class="text-sm text-destructive"
        >
          {{ payError.message }}
        </p>
      </li>
    </ul>
  </section>
</template>
