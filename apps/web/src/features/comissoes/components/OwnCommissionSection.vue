<script setup lang="ts">
import { useOwnCommissionActivations } from '../queries'
import ActivationList from './ActivationList.vue'
import ProposalAnswer from './ProposalAnswer.vue'
import CommissionEntries from './CommissionEntries.vue'

/** Comissão do próprio barbeiro, na página do vínculo (R18a, R21); responde às propostas (R18b, R18c). */
const props = defineProps<{ membershipId: string }>()
const { data: activations, isPending, isError, refetch } = useOwnCommissionActivations(() => props.membershipId)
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
      aria-label="Carregando a comissão"
    />
    <div
      v-else-if="isError"
      class="flex flex-col gap-2"
    >
      <p>Não foi possível carregar sua comissão.</p>
      <button
        type="button"
        class="h-11 self-start rounded-md border px-4 font-semibold"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </div>
    <p
      v-else-if="!activations?.length"
      class="text-muted-foreground"
    >
      O gerente ainda não definiu sua comissão nesta barbearia.
    </p>
    <ActivationList
      v-else
      :activations="activations"
    >
      <template #actions="{ activation }">
        <ProposalAnswer
          v-if="activation.acceptance === 'pending'"
          :activation-id="activation.id"
        />
      </template>
    </ActivationList>
    <CommissionEntries
      class="mt-3 border-t pt-4"
      :membership-id="membershipId"
    />
  </section>
</template>
