<script setup lang="ts">
import { ref, watch } from 'vue'
import AppShell from '@/components/AppShell.vue'
import { formatDayMonth, formatTime } from '@/lib/dates'
import { useMarkNoticesRead, useNotices } from '../queries'

/**
 * Avisos (spec 004, R5; ADR-0019): mensagens dentro do sistema, mais recentes primeiro. Abrir a
 * página marca tudo como lido; os que estavam não lidos continuam destacados nesta visita.
 */
const { data, isPending, isError, refetch } = useNotices()
const markRead = useMarkNoticesRead()
const newOnOpen = ref<Set<string> | null>(null)

watch(
  data,
  (loaded) => {
    if (!loaded || newOnOpen.value) return
    newOnOpen.value = new Set(loaded.notices.filter((notice) => !notice.read).map((notice) => notice.id))
    if (newOnOpen.value.size > 0) markRead.mutate()
  },
  { immediate: true },
)

const isNew = (id: string) => newOnOpen.value?.has(id) ?? false
</script>

<template>
  <AppShell>
    <h1 class="font-display text-[2rem] font-extrabold leading-tight tracking-[-0.02em]">
      Avisos
    </h1>

    <div aria-live="polite">
      <div
        v-if="isPending"
        class="h-32 animate-pulse rounded-xl bg-muted"
        aria-label="Carregando os avisos"
      />
      <section
        v-else-if="isError"
        class="flex flex-col gap-3 rounded-xl border bg-card p-5"
      >
        <p>Não foi possível carregar os avisos.</p>
        <button
          type="button"
          class="h-11 self-start rounded-md border px-4 font-semibold"
          @click="refetch()"
        >
          Tentar de novo
        </button>
      </section>
      <p
        v-else-if="!data?.notices.length"
        class="rounded-xl border bg-card p-5 text-muted-foreground"
      >
        Nenhum aviso por aqui.
      </p>
      <ul
        v-else
        class="flex flex-col gap-2"
        aria-label="Lista de avisos"
      >
        <li
          v-for="notice in data.notices"
          :key="notice.id"
          class="flex flex-col gap-1 rounded-xl border bg-card p-4"
          :class="isNew(notice.id) ? 'border-l-4 border-l-accent' : ''"
        >
          <span
            v-if="isNew(notice.id)"
            class="text-sm font-semibold"
          >Novo</span>
          <p>{{ notice.message }}</p>
          <span class="text-sm text-muted-foreground">{{ formatDayMonth(notice.createdAt) }} às {{ formatTime(notice.createdAt) }}</span>
        </li>
      </ul>
    </div>
  </AppShell>
</template>
