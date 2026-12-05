<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import type { MembershipSummary } from '@shavey/contracts'
import { ApiError } from '@/lib/http'
import { formatTime, formatWeekdayDay } from '@/lib/dates'
import { useClosures, useCreateClosure, useRemoveClosure } from '../queries'

/**
 * Fechar a agenda (spec 004, R13; ADR-0019): o barbeiro fecha um período numa barbearia em que
 * atende ou em todas. Os agendamentos do período são cancelados com reembolso integral ao cliente.
 */
const props = defineProps<{ memberships: MembershipSummary[] }>()

const ALL = 'todas'
const open = ref(false)
const barbershopId = ref<string>(ALL)
const startsAt = ref('')
const endsAt = ref('')
const result = ref<string | null>(null)
const ids = { shop: useId(), start: useId(), end: useId() }

const { data: closures } = useClosures(() => props.memberships.length > 0)
const create = useCreateClosure()
const remove = useRemoveClosure()

/** "2026-12-07T13:00" do campo → instante com o fuso de São Paulo. */
const toInstant = (local: string) => `${local}:00-03:00`

const errorMessage = computed(() => {
  const error = create.error.value ?? remove.error.value
  if (!error) return null
  if (!(error instanceof ApiError)) return 'Não foi possível salvar. Tente de novo.'
  return error.error?.message ?? 'Confira o período.'
})

async function submit() {
  result.value = null
  const created = await create.mutateAsync({
    ...(barbershopId.value === ALL ? {} : { barbershopId: barbershopId.value }),
    startsAt: toInstant(startsAt.value),
    endsAt: toInstant(endsAt.value),
  })
  const count = created.cancelledCount
  result.value =
    count === 0
      ? 'Agenda fechada. Nenhum agendamento no período.'
      : `Agenda fechada. ${count} agendamento${count > 1 ? 's' : ''} cancelado${count > 1 ? 's' : ''} com reembolso integral ao cliente.`
  open.value = false
}

const period = (start: string, end: string) =>
  `${formatWeekdayDay(start)} ${formatTime(start)} até ${formatWeekdayDay(end)} ${formatTime(end)}`
</script>

<template>
  <section
    v-if="memberships.length"
    class="flex flex-col gap-3 rounded-xl border bg-card p-4"
    aria-labelledby="fechar-agenda"
  >
    <div class="flex items-center justify-between gap-3">
      <h2
        id="fechar-agenda"
        class="font-display text-xl font-extrabold"
      >
        Fechar agenda
      </h2>
      <button
        v-if="!open"
        type="button"
        class="h-10 shrink-0 rounded-md border px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        @click="open = true"
      >
        Fechar período
      </button>
    </div>

    <p
      v-if="result"
      role="status"
    >
      {{ result }}
    </p>

    <form
      v-if="open"
      class="flex flex-col gap-3"
      @submit.prevent="submit"
    >
      <label
        :for="ids.shop"
        class="flex flex-col gap-1"
      >
        <span class="font-semibold">Onde</span>
        <select
          :id="ids.shop"
          v-model="barbershopId"
          class="h-11 rounded-md border border-input bg-card px-3"
        >
          <option :value="ALL">Todas as barbearias</option>
          <option
            v-for="membership in memberships"
            :key="membership.id"
            :value="membership.barbershopId"
          >
            {{ membership.barbershopName }}
          </option>
        </select>
      </label>
      <div class="flex flex-wrap gap-3">
        <label
          :for="ids.start"
          class="flex flex-col gap-1"
        >
          <span class="font-semibold">De</span>
          <input
            :id="ids.start"
            v-model="startsAt"
            type="datetime-local"
            step="900"
            required
            class="h-11 rounded-md border border-input bg-card px-3"
          >
        </label>
        <label
          :for="ids.end"
          class="flex flex-col gap-1"
        >
          <span class="font-semibold">Até</span>
          <input
            :id="ids.end"
            v-model="endsAt"
            type="datetime-local"
            step="900"
            required
            class="h-11 rounded-md border border-input bg-card px-3"
          >
        </label>
      </div>
      <p class="text-sm text-muted-foreground">
        Os agendamentos do período serão cancelados, com reembolso integral ao cliente, e os gerentes serão avisados.
      </p>
      <div class="flex flex-wrap gap-2">
        <button
          type="submit"
          class="h-11 rounded-md bg-destructive px-4 font-semibold text-destructive-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
          :disabled="create.isPending.value"
        >
          Fechar agenda
        </button>
        <button
          type="button"
          class="h-11 rounded-md border px-4 font-semibold"
          @click="open = false"
        >
          Voltar
        </button>
      </div>
    </form>

    <p
      v-if="errorMessage"
      class="text-destructive"
      role="alert"
    >
      {{ errorMessage }}
    </p>

    <ul
      v-if="closures?.length"
      class="flex flex-col divide-y"
      aria-label="Períodos fechados"
    >
      <li
        v-for="closure in closures"
        :key="closure.id"
        class="flex items-center justify-between gap-3 py-2"
      >
        <span class="flex flex-col">
          <span class="font-semibold">{{ closure.barbershop?.name ?? 'Todas as barbearias' }}</span>
          <span class="text-sm text-muted-foreground">{{ period(closure.startsAt, closure.endsAt) }}</span>
        </span>
        <button
          type="button"
          class="h-10 rounded-md border px-3 text-sm font-semibold"
          :disabled="remove.isPending.value"
          @click="remove.mutate(closure.id)"
        >
          Reabrir
        </button>
      </li>
    </ul>
  </section>
</template>
