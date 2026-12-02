<script setup lang="ts">
import type { CommissionRule } from '@shavey/contracts'
import { describeTerms, describeValidity, statusLabel } from '../format'

/** Lista de regras de comissão (R18). O gerente recebe ações por regra pelo slot `actions`. */
defineProps<{ rules: CommissionRule[] }>()
</script>

<template>
  <ul
    class="flex flex-col divide-y divide-border"
    data-testid="commission-rules"
  >
    <li
      v-for="rule in rules"
      :key="rule.id"
      class="flex flex-col gap-2 py-3"
      :class="{ 'text-muted-foreground': rule.status === 'ended' }"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-semibold">{{ rule.service ? rule.service.name : 'Geral (todos os serviços)' }}</span>
        <span
          class="rounded-full border px-2 py-0.5 text-xs font-semibold"
          :class="rule.status === 'active' ? 'border-primary' : 'border-input'"
        >{{ statusLabel[rule.status] }}</span>
      </div>
      <span class="text-sm">{{ describeTerms(rule.terms) }}</span>
      <span class="text-sm text-muted-foreground">{{ describeValidity(rule) }}</span>
      <slot
        name="actions"
        :rule="rule"
      />
    </li>
  </ul>
</template>
