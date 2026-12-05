<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import type { OutstandingChargeReason } from '@shavey/contracts'
import { useMe } from '@/features/conta/queries'
import { formErrorsFrom } from '@/features/conta/form-errors'
import { formatDayMonth, formatTime } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import { goToExternal } from '@/lib/navigation'
import { useChargeCheckout, useOutstandingCharges } from '../queries'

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
        <button
          type="button"
          class="h-10 self-start rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
          :disabled="checkout.isPending.value"
          @click="pay(charge.id)"
        >
          Pagar online
        </button>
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
