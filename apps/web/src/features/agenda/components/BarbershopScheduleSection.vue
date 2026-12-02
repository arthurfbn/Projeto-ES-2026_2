<script setup lang="ts">
import { ref } from 'vue'
import { nextDays, todaySaoPaulo } from '@/lib/dates'
import { useBarbershopSchedule } from '../queries'
import AppointmentCard from './AppointmentCard.vue'

/** Agenda da barbearia por dia, com todos os barbeiros (spec 003, R15). Só na Gestão do gerente. */
const props = defineProps<{ barbershopId: string }>()

const days = nextDays(todaySaoPaulo(), 14)
const date = ref(days[0]?.date ?? todaySaoPaulo())
const { data, isPending, isError, refetch } = useBarbershopSchedule(() => props.barbershopId, date)
</script>

<template>
  <section
    class="flex flex-col gap-4 rounded-xl border bg-card p-5"
    aria-labelledby="agenda-da-barbearia"
  >
    <h2
      id="agenda-da-barbearia"
      class="font-display text-2xl font-extrabold"
    >
      Agenda da barbearia
    </h2>
    <ul
      class="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1"
      aria-label="Dias da agenda"
    >
      <li
        v-for="day in days"
        :key="day.date"
        class="shrink-0"
      >
        <button
          type="button"
          :aria-pressed="date === day.date"
          class="h-10 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          :class="date === day.date ? 'border-accent bg-accent text-accent-foreground' : 'bg-card'"
          @click="date = day.date"
        >
          {{ day.label }}
        </button>
      </li>
    </ul>

    <div aria-live="polite">
      <div
        v-if="isPending"
        class="h-24 animate-pulse rounded-xl bg-muted"
        aria-label="Carregando a agenda da barbearia"
      />
      <div
        v-else-if="isError"
        class="flex flex-col gap-2"
      >
        <p>Não foi possível carregar a agenda.</p>
        <button
          type="button"
          class="h-11 self-start rounded-md border px-4 font-semibold"
          @click="refetch()"
        >
          Tentar de novo
        </button>
      </div>
      <p
        v-else-if="!data?.appointments.length"
        class="text-muted-foreground"
      >
        Nenhum agendamento neste dia.
      </p>
      <div
        v-else
        class="flex flex-col gap-3"
        data-testid="barbershop-schedule"
      >
        <AppointmentCard
          v-for="appointment in data.appointments"
          :key="appointment.id"
          :appointment="appointment"
          actionable
        />
      </div>
    </div>
  </section>
</template>
