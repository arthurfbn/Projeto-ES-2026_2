<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { formatIsoDate, todaySaoPaulo } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import { useCommissionEntries } from '../queries'

/**
 * Lançamentos de comissão do mês (R21): um por atendimento concluído e pago, com a regra aplicada
 * ("sem regra" quando nenhuma valia), e os totais de comissão e gorjeta. Com `barbershopId`, é a
 * visão do gerente na Equipe; sem, a do próprio barbeiro na página do vínculo.
 */
const props = defineProps<{ membershipId: string; barbershopId?: string }>()

const currentMonth = todaySaoPaulo().slice(0, 7)
const month = ref(currentMonth)
// Campo apagado no navegador: segue mostrando o mês atual em vez de pedir um mês inválido.
const queriedMonth = computed(() => (/^\d{4}-\d{2}$/.test(month.value) ? month.value : currentMonth))
const monthId = useId()
const { data, isPending, isError, refetch } = useCommissionEntries({
  membershipId: () => props.membershipId,
  ...(props.barbershopId ? { barbershopId: () => props.barbershopId ?? '' } : {}),
  month: queriedMonth,
})
</script>

<template>
  <div
    class="flex flex-col gap-3"
    data-testid="commission-entries"
  >
    <div class="flex flex-wrap items-end justify-between gap-3">
      <h3 class="font-semibold">
        Lançamentos
      </h3>
      <div class="flex flex-col gap-1">
        <label
          :for="monthId"
          class="text-sm font-semibold"
        >Mês</label>
        <input
          :id="monthId"
          v-model="month"
          type="month"
          required
          class="h-9 rounded-md border border-input bg-card px-2 focus-visible:outline-2 focus-visible:outline-ring"
        >
      </div>
    </div>

    <div
      v-if="isPending"
      class="h-16 animate-pulse rounded-md bg-muted"
      aria-label="Carregando os lançamentos"
    />
    <div
      v-else-if="isError || !data"
      class="flex flex-col gap-2"
    >
      <p>Não foi possível carregar os lançamentos.</p>
      <button
        type="button"
        class="h-9 self-start rounded-md border border-input px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </div>
    <template v-else>
      <dl class="grid grid-cols-2 gap-3">
        <div class="rounded-md bg-muted p-3">
          <dt class="text-sm text-muted-foreground">
            Comissão do mês
          </dt>
          <dd class="font-display text-xl font-extrabold">
            {{ formatCents(data.totals.commissionCents) }}
          </dd>
        </div>
        <div class="rounded-md bg-muted p-3">
          <dt class="text-sm text-muted-foreground">
            Gorjetas
          </dt>
          <dd class="font-display text-xl font-extrabold">
            {{ formatCents(data.totals.tipCents) }}
          </dd>
        </div>
      </dl>

      <p
        v-if="data.entries.length === 0"
        class="text-sm text-muted-foreground"
      >
        Nenhum atendimento concluído neste mês.
      </p>
      <ul
        v-else
        class="flex flex-col divide-y divide-border"
      >
        <li
          v-for="entry in data.entries"
          :key="entry.id"
          class="flex flex-wrap items-start justify-between gap-2 py-2"
        >
          <div class="flex flex-col">
            <span class="font-semibold">{{ formatIsoDate(entry.attendedOn) }} · {{ entry.service.name }}</span>
            <span class="text-sm text-muted-foreground">
              Base {{ formatCents(entry.baseCents) }} ·
              <template v-if="entry.rule">{{ entry.rule.name }}</template>
              <span
                v-else
                class="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground"
              >Sem regra</span>
            </span>
          </div>
          <div class="flex flex-col items-end">
            <span class="font-semibold">{{ formatCents(entry.commissionCents) }}</span>
            <span
              v-if="entry.tipCents > 0"
              class="text-sm text-muted-foreground"
            >+ {{ formatCents(entry.tipCents) }} de gorjeta</span>
          </div>
        </li>
      </ul>
    </template>
  </div>
</template>
