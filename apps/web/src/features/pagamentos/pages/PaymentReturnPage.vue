<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'
import AppShell from '@/components/AppShell.vue'
import { fetchMyAppointments } from '@/features/agenda/api'
import { scheduleQueryKey } from '@/features/agenda/queries'
import { formatIsoDate, formatTime, todaySaoPaulo } from '@/lib/dates'

/**
 * Volta do pagamento online (R17; ADR-0007): quem confirma é o webhook, não esta página. Ela só
 * mostra "processando" e consulta o status do agendamento até ele mudar (ou desistir em ~1 minuto).
 */
const POLL_MS = 2000
const GIVE_UP_MS = 60_000

const route = useRoute()
const appointmentId = computed(() => String(route.query.agendamento ?? ''))
const startedAt = Date.now()
const gaveUp = ref(false)
const timer = setTimeout(() => (gaveUp.value = true), GIVE_UP_MS)
onBeforeUnmount(() => clearTimeout(timer))

const { data, isError } = useQuery({
  queryKey: [...scheduleQueryKey, 'payment-return'] as const,
  queryFn: ({ signal }) => fetchMyAppointments({ onlyClient: true }, signal),
  refetchInterval: (query) => {
    const current = query.state.data?.find((appointment) => appointment.id === appointmentId.value)
    const settled = current && current.status !== 'pending'
    return settled || Date.now() - startedAt > GIVE_UP_MS ? false : POLL_MS
  },
})

const appointment = computed(() => data.value?.find((item) => item.id === appointmentId.value) ?? null)
const state = computed(() => {
  if (isError.value) return 'error'
  const status = appointment.value?.status
  if (status === 'confirmed' || status === 'in_progress' || status === 'completed') return 'confirmed'
  if (status === 'cancelled') return 'cancelled'
  return gaveUp.value ? 'slow' : 'processing'
})

const when = computed(() => {
  const item = appointment.value
  if (!item) return ''
  const day = todaySaoPaulo(new Date(item.startsAt))
  return `${formatIsoDate(day)} às ${formatTime(item.startsAt)}`
})
</script>

<template>
  <AppShell>
    <section
      class="flex flex-col gap-4 rounded-xl border bg-card p-5"
      aria-live="polite"
    >
      <template v-if="state === 'confirmed'">
        <h1 class="font-display text-2xl font-extrabold">
          Pagamento confirmado.
        </h1>
        <p v-if="appointment">
          {{ appointment.service.name }} na {{ appointment.barbershop.name }}, {{ when }}. Horário marcado.
        </p>
        <RouterLink
          :to="{ name: 'schedule', query: { como: 'cliente' } }"
          class="flex h-11 items-center justify-center self-start rounded-md bg-primary px-4 font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Ver na Agenda
        </RouterLink>
      </template>

      <template v-else-if="state === 'cancelled'">
        <h1 class="font-display text-2xl font-extrabold">
          O pagamento não foi concluído.
        </h1>
        <p>O horário foi liberado e nada foi cobrado. Você pode agendar de novo.</p>
        <RouterLink
          :to="{ name: 'home' }"
          class="font-semibold underline underline-offset-4"
        >
          Voltar para o início
        </RouterLink>
      </template>

      <template v-else-if="state === 'error'">
        <p>Não foi possível consultar o pagamento agora. Veja o status na sua Agenda.</p>
        <RouterLink
          :to="{ name: 'schedule', query: { como: 'cliente' } }"
          class="font-semibold underline underline-offset-4"
        >
          Abrir a Agenda
        </RouterLink>
      </template>

      <template v-else>
        <h1 class="font-display text-2xl font-extrabold">
          Processando o pagamento…
        </h1>
        <p v-if="state === 'processing'">
          Assim que a confirmação chegar, seu horário aparece como confirmado. Não feche esta página.
        </p>
        <template v-else>
          <p>A confirmação está demorando. Seu horário segue reservado; o status aparece na sua Agenda.</p>
          <RouterLink
            :to="{ name: 'schedule', query: { como: 'cliente' } }"
            class="font-semibold underline underline-offset-4"
          >
            Abrir a Agenda
          </RouterLink>
        </template>
      </template>
    </section>
  </AppShell>
</template>
