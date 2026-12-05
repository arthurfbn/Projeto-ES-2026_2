<script setup lang="ts">
import { computed, reactive, useId } from 'vue'
import { formatPercentBp } from '@/features/comissoes/format'
import { useMe } from '@/features/conta/queries'
import { formatCents } from '@/lib/money'
import { currentMonth, inputClass } from '../period'
import { useManagerDashboard } from '../queries'

/**
 * Painel do gerente (spec 004, R21): numa barbearia que ele gerencia, ou o geral (todas somadas):
 * faturamento, comissões, resultado (faturamento − comissões; não é lucro), margem, cancelamentos,
 * não comparecimentos e faturamento e comissão de cada barbeiro.
 */
const { data: me } = useMe()

const filters = reactive({ ...currentMonth(), barbershopId: '' })
const ids = { from: useId(), to: useId(), shop: useId() }

const query = computed(() => ({
  ...(filters.from ? { from: filters.from } : {}),
  ...(filters.to ? { to: filters.to } : {}),
  ...(filters.barbershopId ? { barbershopId: filters.barbershopId } : {}),
}))
const { data, isPending, isError, error, refetch } = useManagerDashboard(query)

const cards = computed(() => {
  const totals = data.value?.totals
  if (!totals) return []
  return [
    { label: 'Faturamento', value: formatCents(totals.revenueCents) },
    { label: 'Comissões', value: formatCents(totals.commissionCents) },
    { label: 'Resultado', value: formatCents(totals.resultCents) },
    { label: 'Margem', value: totals.marginBp === null ? '—' : formatPercentBp(totals.marginBp) },
    { label: 'Cancelamentos', value: String(totals.cancelledCount) },
    { label: 'Não compareceu', value: String(totals.noShowCount) },
  ]
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div class="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
        <label
          :for="ids.shop"
          class="text-sm font-semibold"
        >Barbearia</label>
        <select
          :id="ids.shop"
          v-model="filters.barbershopId"
          :class="inputClass"
        >
          <option value="">
            Todas (geral)
          </option>
          <option
            v-for="shop in me?.managedBarbershops ?? []"
            :key="shop.id"
            :value="shop.id"
          >
            {{ shop.name }}
          </option>
        </select>
      </div>
      <div class="flex flex-col gap-1.5">
        <label
          :for="ids.from"
          class="text-sm font-semibold"
        >De</label>
        <input
          :id="ids.from"
          v-model="filters.from"
          type="date"
          :class="inputClass"
        >
      </div>
      <div class="flex flex-col gap-1.5">
        <label
          :for="ids.to"
          class="text-sm font-semibold"
        >Até</label>
        <input
          :id="ids.to"
          v-model="filters.to"
          type="date"
          :class="inputClass"
        >
      </div>
    </div>

    <div aria-live="polite">
      <div
        v-if="isPending"
        class="h-40 animate-pulse rounded-xl bg-muted"
        aria-label="Carregando o painel"
      />
      <section
        v-else-if="isError || !data"
        class="flex flex-col gap-3 rounded-xl border bg-card p-5"
      >
        <p>{{ error?.message || 'Não foi possível carregar o painel.' }}</p>
        <button
          type="button"
          class="h-11 self-start rounded-md border px-4 font-semibold"
          @click="refetch()"
        >
          Tentar de novo
        </button>
      </section>
      <div
        v-else
        class="flex flex-col gap-6"
        data-testid="manager-dashboard"
      >
        <dl class="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div
            v-for="card in cards"
            :key="card.label"
            class="flex flex-col gap-1 rounded-xl border bg-card p-4"
          >
            <dt class="text-sm text-muted-foreground">
              {{ card.label }}
            </dt>
            <dd class="font-display text-2xl font-extrabold tabular-nums">
              {{ card.value }}
            </dd>
          </div>
        </dl>
        <p class="text-sm text-muted-foreground">
          Resultado = faturamento − comissões. Não é lucro: o Shavey ainda não registra despesas.
        </p>

        <section
          class="flex flex-col gap-3 rounded-xl border bg-card p-5"
          aria-labelledby="team-title"
        >
          <h2
            id="team-title"
            class="font-display text-xl font-extrabold"
          >
            Equipe
          </h2>
          <p v-if="!data.barbers.length">
            Nenhum barbeiro na equipe.
          </p>
          <ul
            v-else
            class="flex flex-col divide-y divide-border"
          >
            <li
              v-for="barber in data.barbers"
              :key="barber.membershipId"
              class="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <span>
                <span class="font-semibold">{{ barber.name }}</span>
                <span
                  v-if="!data.barbershopId && data.barbershops.length > 1"
                  class="text-sm text-muted-foreground"
                > · {{ barber.barbershop.name }}</span>
                <span class="block text-sm text-muted-foreground">
                  {{ barber.completedCount }} {{ barber.completedCount === 1 ? 'atendimento' : 'atendimentos' }}
                </span>
              </span>
              <span class="text-right tabular-nums">
                <span class="block font-semibold">{{ formatCents(barber.revenueCents) }}</span>
                <span class="block text-sm text-muted-foreground">comissão {{ formatCents(barber.commissionCents) }}</span>
              </span>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </div>
</template>
