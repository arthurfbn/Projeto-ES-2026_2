<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CommissionRule } from '@shavey/contracts'
import { useMemberships } from '@/features/barbearias/queries'
import { formErrorsFrom } from '@/features/conta/form-errors'
import { todaySaoPaulo } from '@/lib/dates'
import { describeDuration, describeScope, describeTerms, describeWeekdays } from '../format'
import { useCommissionCatalog, useCommissionMutations } from '../queries'
import CommissionRuleForm from './CommissionRuleForm.vue'

/**
 * Catálogo de comissões da barbearia (R18, R18a; ADR-0025). A regra é cadastrada uma vez e
 * **ativada** para um ou vários barbeiros, quantas vezes o gerente quiser.
 */
const props = defineProps<{ barbershopId: string }>()

const { data: rules, isPending, isError, refetch } = useCommissionCatalog(() => props.barbershopId)
const { data: memberships } = useMemberships(() => props.barbershopId)
const { createRule, activate } = useCommissionMutations(() => props.barbershopId)

/** Só quem tem vínculo ativo recebe comissão. */
const barbers = computed(() => (memberships.value ?? []).filter((membership) => membership.isActive))

const activating = ref<{ ruleId: string; membershipIds: string[]; startsOn: string } | null>(null)
const activationError = ref<{ ruleId: string; message: string } | null>(null)
const activated = ref<string | null>(null)

function openActivation(rule: CommissionRule) {
  activationError.value = null
  activated.value = null
  activating.value = { ruleId: rule.id, membershipIds: [], startsOn: todaySaoPaulo() }
}

async function confirmActivation(rule: CommissionRule) {
  const form = activating.value
  if (!form || form.membershipIds.length === 0) return
  activationError.value = null
  try {
    const created = await activate.mutateAsync({ ...form })
    const names = created.map((activation) => activation.barber.name).join(', ')
    activated.value = `"${rule.name}" ativada para ${names}.`
    activating.value = null
  } catch (failure) {
    const { general, fields } = formErrorsFrom(failure)
    activationError.value = {
      ruleId: rule.id,
      message: general ?? fields.startsOn ?? 'Não foi possível ativar a regra. Tente de novo.',
    }
  }
}

const smallButton =
  'h-9 rounded-md border border-input px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60'
</script>

<template>
  <section
    class="flex flex-col gap-4 rounded-xl border bg-card p-5"
    aria-labelledby="commission-catalog-title"
  >
    <div class="flex flex-col gap-1">
      <h2
        id="commission-catalog-title"
        class="font-display text-2xl font-extrabold"
      >
        Comissões
      </h2>
      <p class="text-sm text-muted-foreground">
        Cadastre a regra uma vez e ative para quem quiser, quantas vezes precisar.
      </p>
    </div>

    <div
      v-if="isPending"
      class="h-24 animate-pulse rounded-md bg-muted"
      aria-label="Carregando o catálogo de comissões"
    />
    <div
      v-else-if="isError"
      class="flex flex-col gap-3"
    >
      <p>Não foi possível carregar as regras de comissão.</p>
      <button
        type="button"
        class="h-11 self-start rounded-md border px-4 font-semibold"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </div>

    <template v-else>
      <p
        v-if="!rules?.length"
        class="text-muted-foreground"
      >
        Nenhuma regra no catálogo ainda.
      </p>
      <ul
        v-else
        class="flex flex-col divide-y divide-border"
        data-testid="commission-catalog"
      >
        <li
          v-for="rule in rules"
          :key="rule.id"
          class="flex flex-col gap-2 py-3"
        >
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="flex flex-col">
              <span class="font-semibold">{{ rule.name }}</span>
              <span class="text-sm">{{ describeTerms(rule.terms) }}</span>
              <span class="text-sm text-muted-foreground">
                {{ describeScope(rule) }} · {{ describeDuration(rule) }} · {{ describeWeekdays(rule) }}
              </span>
            </div>
            <button
              v-if="activating?.ruleId !== rule.id"
              type="button"
              :class="[smallButton, 'shrink-0']"
              :aria-label="`Ativar ${rule.name}`"
              @click="openActivation(rule)"
            >
              Ativar
            </button>
          </div>

          <div
            v-if="activating?.ruleId === rule.id"
            class="flex flex-col gap-3 rounded-lg border border-input bg-muted p-3"
          >
            <fieldset class="flex flex-col gap-2">
              <legend class="mb-1 text-sm font-semibold">
                Para quem
              </legend>
              <p
                v-if="!barbers.length"
                class="text-sm text-muted-foreground"
              >
                Nenhum barbeiro com vínculo ativo nesta barbearia.
              </p>
              <label
                v-for="barber in barbers"
                :key="barber.id"
                class="flex items-center gap-2 text-sm font-semibold"
              >
                <input
                  v-model="activating.membershipIds"
                  type="checkbox"
                  :value="barber.id"
                  class="size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                {{ barber.barber.name }}
              </label>
            </fieldset>
            <label class="flex flex-col gap-1 text-sm font-semibold">
              Começa em
              <input
                v-model="activating.startsOn"
                type="date"
                :min="todaySaoPaulo()"
                class="h-10 rounded-md border border-input bg-card px-2 font-normal focus-visible:outline-2 focus-visible:outline-ring"
              >
            </label>
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                class="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
                :disabled="activate.isPending.value || activating.membershipIds.length === 0"
                @click="confirmActivation(rule)"
              >
                Ativar para {{ activating.membershipIds.length }}
              </button>
              <button
                type="button"
                :class="smallButton"
                @click="activating = null"
              >
                Cancelar
              </button>
            </div>
          </div>
          <p
            v-if="activationError?.ruleId === rule.id"
            role="alert"
            class="text-sm text-destructive"
          >
            {{ activationError.message }}
          </p>
        </li>
      </ul>
      <p
        v-if="activated"
        role="status"
        class="text-sm font-semibold"
      >
        {{ activated }}
      </p>

      <CommissionRuleForm
        :barbershop-id="barbershopId"
        :save="(input) => createRule.mutateAsync(input)"
      />
    </template>
  </section>
</template>
