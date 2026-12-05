<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppShell from '@/components/AppShell.vue'
import { useMe } from '@/features/conta/queries'
import BarberDashboard from '../components/BarberDashboard.vue'
import ManagerDashboard from '../components/ManagerDashboard.vue'

/**
 * Painel (spec 004, R20, R21; CONTEXT "Painel"): o do barbeiro (o que ele gerou e ganhou) e o do
 * gerente (barbearias que administra). Quem é os dois escolhe; \`?como=gerente\` abre o do gerente.
 */
const { data: me } = useMe()
const route = useRoute()
const router = useRouter()

const isBarber = computed(() => Boolean(me.value?.memberships.length))
const isManager = computed(() => Boolean(me.value?.managedBarbershops.length))
const view = computed<'barber' | 'manager'>(() =>
  isManager.value && (route.query.como === 'gerente' || !isBarber.value) ? 'manager' : 'barber',
)

function choose(next: 'barber' | 'manager') {
  void router.replace({ name: 'dashboard', query: next === 'manager' ? { como: 'gerente' } : {} })
}

const options = [
  { value: 'barber', label: 'Como barbeiro' },
  { value: 'manager', label: 'Como gerente' },
] as const
</script>

<template>
  <AppShell>
    <h1 class="font-display text-[2rem] font-extrabold leading-tight tracking-[-0.02em]">
      Painel
    </h1>

    <p
      v-if="me && !isBarber && !isManager"
      class="rounded-xl border bg-card p-5"
    >
      Você ainda não atende nem gerencia nenhuma barbearia. Quando isso acontecer, seus números aparecem aqui.
    </p>

    <template v-else-if="me">
      <ul
        v-if="isBarber && isManager"
        class="flex gap-2"
        aria-label="Painel"
      >
        <li
          v-for="option in options"
          :key="option.value"
        >
          <button
            type="button"
            :aria-pressed="view === option.value"
            class="h-10 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            :class="view === option.value ? 'border-accent bg-accent text-accent-foreground' : 'bg-card'"
            @click="choose(option.value)"
          >
            {{ option.label }}
          </button>
        </li>
      </ul>

      <ManagerDashboard v-if="view === 'manager'" />
      <BarberDashboard v-else />
    </template>
  </AppShell>
</template>
