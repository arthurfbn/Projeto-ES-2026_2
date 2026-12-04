<script setup lang="ts">
import type { OutstandingChargeReason } from '@shavey/contracts'
import { useMe } from '@/features/conta/queries'
import { formatDayMonth, formatTime } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import { useOutstandingCharges } from '../queries'

/**
 * Cobranças em aberto do cliente (spec 004, R7): o que ficou devido de um cancelamento tardio sem
 * pagamento ou de um não comparecimento. Só aparece quando existe alguma.
 */
const { data: me } = useMe()
const { data } = useOutstandingCharges(() => Boolean(me.value))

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
    <ul class="flex flex-col divide-y divide-border">
      <li
        v-for="charge in data.charges"
        :key="charge.id"
        class="flex flex-wrap items-start justify-between gap-2 py-2"
      >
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
      </li>
    </ul>
  </section>
</template>
