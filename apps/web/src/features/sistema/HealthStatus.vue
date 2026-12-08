<script setup lang="ts">
import { computed } from 'vue'
import { useHealth } from './queries'

const { data, isPending, isError, refetch } = useHealth()

const label = computed(() => {
  if (isPending.value) return 'Ligando a máquina…'
  if (isError.value || !data.value) return 'Não foi possível falar com o servidor.'
  if (data.value.database === 'down') return 'Servidor no ar, banco de dados fora.'
  return 'Máquina ligada: servidor e banco no ar.'
})

const healthy = computed(() => data.value?.status === 'ok')
</script>

<!-- Rodapé discreto da página inicial: serve para acordar e conferir a API do plano gratuito. -->
<template>
  <footer
    class="flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-4 text-sm text-muted-foreground"
    aria-live="polite"
  >
    <span
      class="size-2 shrink-0 rounded-full"
      :class="healthy ? 'bg-foreground' : isPending ? 'bg-muted-foreground' : 'bg-destructive'"
      aria-hidden="true"
    />
    <span data-testid="health-label">{{ label }}</span>
    <span v-if="data">· Versão {{ data.version }}</span>
    <button
      v-if="isError"
      type="button"
      class="h-11 rounded-md border px-3 font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      @click="refetch()"
    >
      Tentar de novo
    </button>
  </footer>
</template>
