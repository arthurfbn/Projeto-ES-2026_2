<script setup lang="ts">
import type { CommissionActivation } from '@shavey/contracts'
import { acceptanceLabel, describePeriod, describeScope, describeTerms, describeWeekdays, statusLabel } from '../format'

/** Ativações de comissão de um barbeiro (R18a). O gerente recebe ações por ativação pelo slot `actions`. */
defineProps<{ activations: CommissionActivation[] }>()
</script>

<template>
  <ul
    class="flex flex-col divide-y divide-border"
    data-testid="commission-activations"
  >
    <li
      v-for="activation in activations"
      :key="activation.id"
      class="flex flex-col gap-2 py-3"
      :class="{
        'text-muted-foreground':
          activation.status === 'ended' || activation.acceptance === 'declined' || activation.acceptance === 'expired',
      }"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-semibold">{{ activation.rule.name }}</span>
        <span
          class="rounded-full border px-2 py-0.5 text-xs font-semibold"
          :class="activation.status === 'active' ? 'border-primary' : 'border-input'"
        >{{ statusLabel[activation.status] }}</span>
        <span
          v-if="acceptanceLabel[activation.acceptance]"
          class="rounded-full border border-dashed px-2 py-0.5 text-xs font-semibold"
          data-testid="activation-acceptance"
        >{{ acceptanceLabel[activation.acceptance] }}</span>
        <!-- Com mais de uma ativação valendo no mesmo escopo, esta é a que o atendimento de hoje usa. -->
        <span
          v-if="activation.effective"
          class="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground"
        >Vale hoje</span>
      </div>
      <span class="text-sm">
        {{ describeTerms(activation.rule.terms) }} · {{ describeScope(activation.rule) }}<template
          v-if="activation.rule.weekdays.length > 0"
        > · {{ describeWeekdays(activation.rule) }}</template>
      </span>
      <span class="text-sm text-muted-foreground">{{ describePeriod(activation) }}</span>
      <slot
        name="actions"
        :activation="activation"
      />
    </li>
  </ul>
</template>
