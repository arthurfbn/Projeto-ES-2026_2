<script setup lang="ts">
import { useMe } from '@/features/conta/queries'
import { formatIsoDate } from '@/lib/dates'
import { describePeriod, describeScope, describeTerms } from '../format'
import { useCommissionProposals } from '../queries'
import ProposalAnswer from './ProposalAnswer.vue'

/**
 * Propostas de comissão no Início (spec 003, R18b, R18c): mudança que desfavorece o barbeiro só vale
 * se ele aceitar até o dia do início; sem resposta, ele segue na comissão atual. Só aparece se houver.
 */
const { data: me } = useMe()
const { data: proposals } = useCommissionProposals(() => Boolean(me.value?.memberships.length))
</script>

<template>
  <section
    v-if="proposals?.length"
    class="flex flex-col gap-3 rounded-xl border bg-card p-5"
    aria-labelledby="commission-proposals-title"
    data-testid="commission-proposals"
  >
    <h2
      id="commission-proposals-title"
      class="font-display text-xl font-extrabold"
    >
      Propostas de comissão
    </h2>
    <p class="text-sm">
      A barbearia quer mudar sua comissão para uma que paga menos (ou que não dá para comparar). Ela só vale se você
      aceitar; sem resposta, você segue na comissão atual.
    </p>
    <ul class="flex flex-col divide-y divide-border">
      <li
        v-for="proposal in proposals"
        :key="proposal.activation.id"
        class="flex flex-col gap-2 py-3"
      >
        <span class="font-semibold">{{ proposal.barbershop.name }} · {{ proposal.activation.rule.name }}</span>
        <span class="text-sm">
          {{ describeTerms(proposal.activation.rule.terms) }} · {{ describeScope(proposal.activation.rule) }}
        </span>
        <span class="text-sm text-muted-foreground">
          {{ describePeriod(proposal.activation) }} · responda até {{ formatIsoDate(proposal.respondBy) }}
        </span>
        <ProposalAnswer :activation-id="proposal.activation.id" />
      </li>
    </ul>
  </section>
</template>
