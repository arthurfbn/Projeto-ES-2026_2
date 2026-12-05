<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppShell from '@/components/AppShell.vue'
import { formatWeekdayDay } from '@/lib/dates'
import { useMe } from '@/features/conta/queries'
import AppointmentCard from '../components/AppointmentCard.vue'
import ClosuresSection from '../components/ClosuresSection.vue'
import { groupByDay } from '../labels'
import { useMyAppointments } from '../queries'

/**
 * Agenda (spec 003, R12; ADR-0022): os horários que a pessoa marcou como cliente e os que atende
 * como barbeiro. `?como=cliente` é "Meus agendamentos". Próximos (de hoje em diante) ou
 * Anteriores (`?quando=anteriores`, do mais recente ao mais antigo), onde o cliente avalia (R19).
 */
type View = 'tudo' | 'cliente' | 'atendendo'
const views: { value: View; label: string }[] = [
  { value: 'tudo', label: 'Tudo' },
  { value: 'cliente', label: 'Como cliente' },
  { value: 'atendendo', label: 'Atendendo' },
]

const route = useRoute()
const router = useRouter()
const view = computed<View>(() => {
  const como = route.query.como
  return como === 'cliente' || como === 'atendendo' ? como : 'tudo'
})

const past = computed(() => route.query.quando === 'anteriores')
const { data, isPending, isError, refetch } = useMyAppointments(
  () => view.value === 'cliente',
  () => past.value,
)
const visible = computed(() =>
  (data.value ?? []).filter((appointment) => view.value !== 'atendendo' || appointment.role === 'barber'),
)
const days = computed(() => groupByDay(visible.value, (appointment) => formatWeekdayDay(appointment.startsAt)))

/** Spec 004, R13: quem tem vínculo de barbeiro pode fechar a agenda. */
const { data: me } = useMe()

function show(next: { view?: View; past?: boolean }) {
  const nextView = next.view ?? view.value
  const nextPast = next.past ?? past.value
  void router.replace({
    name: 'schedule',
    query: {
      ...(nextView === 'tudo' ? {} : { como: nextView }),
      ...(nextPast ? { quando: 'anteriores' } : {}),
    },
  })
}
</script>

<template>
  <AppShell>
    <h1 class="font-display text-[2rem] font-extrabold leading-tight tracking-[-0.02em]">
      Agenda
    </h1>

    <ClosuresSection :memberships="me?.memberships ?? []" />

    <ul
      class="flex gap-2"
      aria-label="Mostrar"
    >
      <li
        v-for="option in views"
        :key="option.value"
      >
        <button
          type="button"
          :aria-pressed="view === option.value"
          class="h-10 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          :class="view === option.value ? 'border-accent bg-accent text-accent-foreground' : 'bg-card'"
          @click="show({ view: option.value })"
        >
          {{ option.label }}
        </button>
      </li>
    </ul>

    <ul
      class="flex gap-2"
      aria-label="Período"
    >
      <li
        v-for="option in [{ past: false, label: 'Próximos' }, { past: true, label: 'Anteriores' }]"
        :key="option.label"
      >
        <button
          type="button"
          :aria-pressed="past === option.past"
          class="h-10 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          :class="past === option.past ? 'border-accent bg-accent text-accent-foreground' : 'bg-card'"
          @click="show({ past: option.past })"
        >
          {{ option.label }}
        </button>
      </li>
    </ul>

    <div aria-live="polite">
      <div
        v-if="isPending"
        class="h-40 animate-pulse rounded-xl bg-muted"
        aria-label="Carregando a agenda"
      />
      <section
        v-else-if="isError"
        class="flex flex-col gap-3 rounded-xl border bg-card p-5"
      >
        <p>Não foi possível carregar a agenda.</p>
        <button
          type="button"
          class="h-11 self-start rounded-md border px-4 font-semibold"
          @click="refetch()"
        >
          Tentar de novo
        </button>
      </section>
      <section
        v-else-if="!days.length"
        class="flex flex-col gap-3 rounded-xl border bg-card p-5"
      >
        <p v-if="past">
          Nenhum agendamento anterior.
        </p>
        <p v-else>
          Agenda zerada, cabeça leve.
        </p>
        <RouterLink
          :to="{ name: 'home' }"
          class="font-semibold underline underline-offset-4"
        >
          Buscar uma barbearia
        </RouterLink>
      </section>
      <div
        v-else
        class="flex flex-col gap-6"
      >
        <section
          v-for="group in days"
          :key="group.day"
          class="flex flex-col gap-3"
          :aria-label="group.day"
        >
          <h2 class="font-display text-xl font-extrabold">
            {{ group.day }}
          </h2>
          <AppointmentCard
            v-for="appointment in group.items"
            :key="`${appointment.id}-${appointment.role}`"
            :appointment="appointment"
            :role="appointment.role"
            :actionable="appointment.role === 'barber'"
            :review="appointment.review"
          />
        </section>
      </div>
    </div>
  </AppShell>
</template>
