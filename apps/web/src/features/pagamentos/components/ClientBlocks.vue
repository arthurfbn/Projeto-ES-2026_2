<script setup lang="ts">
import { formatDayMonth } from '@/lib/dates'
import { useBlockMutations, useClientBlocks } from '../queries'

/**
 * Clientes bloqueados (spec 004, R10, R11): o gerente vê todos os bloqueios da barbearia; o
 * barbeiro, os que ele criou para si. O bloqueio não cai com a quitação: a lista mostra quando a
 * cobrança foi quitada, e só o desbloqueio libera o cliente.
 */
const props = defineProps<{ barbershopId: string }>()
const { data, isPending, isError, refetch } = useClientBlocks(() => props.barbershopId)
const { unblock } = useBlockMutations(() => props.barbershopId)

const smallButton =
  'h-9 rounded-md border border-input px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60'
</script>

<template>
  <section
    class="flex flex-col gap-3 rounded-xl border bg-card p-5"
    aria-labelledby="blocks-title"
  >
    <h2
      id="blocks-title"
      class="font-display text-xl font-extrabold"
    >
      Clientes bloqueados
    </h2>
    <div
      v-if="isPending"
      class="h-16 animate-pulse rounded-md bg-muted"
      aria-label="Carregando os bloqueios"
    />
    <div
      v-else-if="isError || !data"
      class="flex flex-col gap-2"
    >
      <p>Não foi possível carregar os bloqueios.</p>
      <button
        type="button"
        :class="[smallButton, 'self-start']"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </div>
    <p
      v-else-if="!data.blocks.length"
      class="text-muted-foreground"
    >
      Nenhum cliente bloqueado.
    </p>
    <ul
      v-else
      class="flex flex-col divide-y divide-border"
    >
      <li
        v-for="block in data.blocks"
        :key="block.id"
        class="flex flex-wrap items-center justify-between gap-2 py-2"
      >
        <span class="flex flex-col">
          <span class="font-semibold">{{ block.client.name }}</span>
          <span class="text-sm text-muted-foreground">
            {{ block.scope === 'barbershop' ? 'Na barbearia' : `Só com ${block.barber?.name ?? 'o barbeiro'}` }} ·
            {{
              block.chargeSettledAt
                ? `cobrança quitada em ${formatDayMonth(block.chargeSettledAt)}`
                : 'cobrança ainda em aberto'
            }}
          </span>
        </span>
        <button
          type="button"
          :class="smallButton"
          :disabled="unblock.isPending.value"
          @click="unblock.mutate(block.id)"
        >
          Desbloquear
        </button>
      </li>
    </ul>
  </section>
</template>
