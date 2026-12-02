<script setup lang="ts">
import { useOwnCommissionRules } from '../queries'
import CommissionRuleList from './CommissionRuleList.vue'

/** Regras de comissão do próprio barbeiro, na página do vínculo (R18; só leitura). */
const props = defineProps<{ membershipId: string }>()
const { data: rules, isPending, isError, refetch } = useOwnCommissionRules(() => props.membershipId)
</script>

<template>
  <section
    class="flex flex-col gap-2 rounded-xl border bg-card p-5"
    aria-labelledby="commission-title"
  >
    <h2
      id="commission-title"
      class="font-display text-xl font-extrabold"
    >
      Comissão
    </h2>
    <div
      v-if="isPending"
      class="h-16 animate-pulse rounded-md bg-muted"
      aria-label="Carregando as regras de comissão"
    />
    <div
      v-else-if="isError"
      class="flex flex-col gap-2"
    >
      <p>Não foi possível carregar suas regras de comissão.</p>
      <button
        type="button"
        class="h-11 self-start rounded-md border px-4 font-semibold"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </div>
    <p
      v-else-if="!rules?.length"
      class="text-muted-foreground"
    >
      O gerente ainda não definiu sua comissão nesta barbearia.
    </p>
    <CommissionRuleList
      v-else
      :rules="rules"
    />
  </section>
</template>
