<script setup lang="ts">
import { computed, reactive, useId } from 'vue'
import AppShell from '@/components/AppShell.vue'
import { formatPercentBp } from '@/features/comissoes/format'
import { useMe } from '@/features/conta/queries'
import { todaySaoPaulo } from '@/lib/dates'
import { formatCents } from '@/lib/money'
import { useBarberDashboard } from '../queries'

/**
 * Painel do barbeiro (spec 004, R20): o que ele gerou e ganhou no período, em todas as barbearias
 * em que atende ou numa. Números, sem gráficos (fora de escopo da #71).
 */
const { data: me } = useMe()

const today = todaySaoPaulo()
const month = today.slice(0, 7)
const lastDay = (() => {
  const [year = 0, monthNumber = 1] = month.split('-').map(Number)
  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10)
})()

const filters = reactive({ from: `${month}-01`, to: lastDay, barbershopId: '' })
const ids = { from: useId(), to: useId(), shop: useId() }

const shops = computed(() => {
  const seen = new Map<string, string>()
  for (const membership of me.value?.memberships ?? []) seen.set(membership.barbershopId, membership.barbershopName)
  return [...seen].map(([id, name]) => ({ id, name }))
})

const query = computed(() => ({
  ...(filters.from ? { from: filters.from } : {}),
  ...(filters.to ? { to: filters.to } : {}),
  ...(filters.barbershopId ? { barbershopId: filters.barbershopId } : {}),
}))
const { data, isPending, isError, error, refetch } = useBarberDashboard(query)

const rating = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const cards = computed(() => {
  const totals = data.value?.totals
  if (!totals) return []
  return [
    { label: 'Faturamento', value: formatCents(totals.revenueCents) },
    { label: 'Comissão', value: formatCents(totals.commissionCents) },
    { label: 'Gorjetas', value: formatCents(totals.tipCents) },
    { label: 'Margem', value: totals.marginBp === null ? '—' : formatPercentBp(totals.marginBp) },
    { label: 'Ticket médio', value: totals.averageTicketCents === null ? '—' : formatCents(totals.averageTicketCents) },
    { label: 'Atendimentos', value: String(totals.completedCount) },
  ]
})

const inputClass =
  'h-11 w-full rounded-md border border-input bg-card px-3 text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring'
</script>

<template>
  <AppShell>
    <h1 class="font-display text-[2rem] font-extrabold leading-tight tracking-[-0.02em]">
      Painel
    </h1>

    <p
      v-if="me && !me.memberships.length"
      class="rounded-xl border bg-card p-5"
    >
      Você ainda não atende em nenhuma barbearia. Quando aceitar um convite e concluir atendimentos, seus números
      aparecem aqui.
    </p>

    <template v-else>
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
              Todas
            </option>
            <option
              v-for="shop in shops"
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
          data-testid="barber-dashboard"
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

          <section
            class="flex flex-col gap-3 rounded-xl border bg-card p-5"
            aria-labelledby="ratings-title"
          >
            <h2
              id="ratings-title"
              class="font-display text-xl font-extrabold"
            >
              Avaliações
            </h2>
            <p v-if="data.totals.averageRating === null">
              Nenhuma avaliação no período.
            </p>
            <template v-else>
              <p>
                <span class="font-display text-2xl font-extrabold">{{ rating(data.totals.averageRating) }} de 5</span>
                <span class="text-muted-foreground">
                  · {{ data.totals.reviewCount }} {{ data.totals.reviewCount === 1 ? 'avaliação' : 'avaliações' }}</span>
              </p>
              <h3 class="font-semibold">
                Serviços mais bem avaliados
              </h3>
              <ol class="flex flex-col divide-y divide-border">
                <li
                  v-for="top in data.topServices"
                  :key="`${top.barbershop.id}-${top.service.id}`"
                  class="flex items-center justify-between gap-3 py-2"
                >
                  <span>
                    <span class="font-semibold">{{ top.service.name }}</span>
                    <span
                      v-if="!data.barbershopId && shops.length > 1"
                      class="text-sm text-muted-foreground"
                    > · {{ top.barbershop.name }}</span>
                  </span>
                  <span class="tabular-nums">{{ rating(top.averageRating) }} de 5 ({{ top.reviewCount }})</span>
                </li>
              </ol>
            </template>
          </section>
        </div>
      </div>
    </template>
  </AppShell>
</template>
