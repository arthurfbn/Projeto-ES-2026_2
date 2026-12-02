<script setup lang="ts">
import { computed, reactive, ref, useId } from 'vue'
import {
  createCommissionRuleRequestSchema,
  fieldErrors,
  type CommissionRule,
  type CreateCommissionRuleRequest,
} from '@shavey/contracts'
import TextField from '@/components/TextField.vue'
import { formErrorsFrom, type FormErrors } from '@/features/conta/form-errors'
import { useServices } from '@/features/barbearias/queries'
import { todaySaoPaulo } from '@/lib/dates'
import { parseMoneyToCents } from '@/lib/money'
import { parsePercentToBp } from '../format'
import { useCommissionRuleMutations, useCommissionRules } from '../queries'
import CommissionRuleList from './CommissionRuleList.vue'

/**
 * Regras de comissão do vínculo, para o gerente (R18; ADR-0014, ADR-0023). A regra não é editada:
 * encerra-se e cria-se outra; só a que ainda não começou é excluída (decisão de 01/12).
 */
const props = defineProps<{ barbershopId: string; membershipId: string; barberName: string }>()

const { data: rules, isPending, isError, refetch } = useCommissionRules(
  () => props.barbershopId,
  () => props.membershipId,
)
const { data: services } = useServices(() => props.barbershopId)
const { create, end, remove } = useCommissionRuleMutations(() => props.barbershopId, () => props.membershipId)

const ids = { kind: useId(), scope: useId(), from: useId(), until: useId() }
const kinds = [
  { value: 'percentage', label: 'Percentual' },
  { value: 'fixed', label: 'Valor fixo' },
  { value: 'tiered', label: 'Escalonada' },
] as const

type Kind = (typeof kinds)[number]['value']
type TierRow = { upTo: string; percent: string }

const blank = () => ({
  kind: 'percentage' as Kind,
  serviceId: '',
  percent: '',
  fixed: '',
  tiers: [{ upTo: '', percent: '' }, { upTo: '', percent: '' }] as TierRow[],
  validFrom: todaySaoPaulo(),
  validUntil: '',
})
const form = reactive(blank())
const errors = ref<FormErrors>({ fields: {} })
const saved = ref<string | null>(null)

const activeServices = computed(() => (services.value ?? []).filter((service) => service.isActive))

/** O que foi digitado, no formato do contrato (pontos-base e centavos). */
function toRequest(): CreateCommissionRuleRequest {
  const scope = { serviceId: form.serviceId || null, validFrom: form.validFrom, validUntil: form.validUntil || null }
  if (form.kind === 'percentage') return { kind: 'percentage', percentageBp: parsePercentToBp(form.percent), ...scope }
  if (form.kind === 'fixed') return { kind: 'fixed', fixedCents: parseMoneyToCents(form.fixed), ...scope }
  const tiers = form.tiers.map((row, index) => ({
    upToCents: index === form.tiers.length - 1 ? null : parseMoneyToCents(row.upTo),
    percentageBp: parsePercentToBp(row.percent),
  }))
  return { kind: 'tiered', tiers, ...scope }
}

async function submit() {
  saved.value = null
  const request = toRequest()
  const parsed = createCommissionRuleRequestSchema.safeParse(request)
  if (!parsed.success) {
    errors.value = { fields: fieldErrors(parsed.error) }
    return
  }
  errors.value = { fields: {} }
  try {
    await create.mutateAsync(parsed.data)
    saved.value = 'Regra criada.'
    Object.assign(form, blank())
  } catch (failure) {
    errors.value = formErrorsFrom(failure)
  }
}

const addTier = () => form.tiers.splice(form.tiers.length - 1, 0, { upTo: '', percent: '' })
const removeTier = (index: number) => form.tiers.splice(index, 1)

/** Encerrar: data do fim, hoje por padrão. */
const ending = ref<{ ruleId: string; validUntil: string } | null>(null)
const actionError = ref<{ ruleId: string; message: string } | null>(null)

async function confirmEnd(rule: CommissionRule) {
  if (!ending.value) return
  actionError.value = null
  try {
    await end.mutateAsync({ ruleId: rule.id, validUntil: ending.value.validUntil })
    ending.value = null
  } catch (failure) {
    const { general, fields } = formErrorsFrom(failure)
    actionError.value = { ruleId: rule.id, message: general ?? fields.validUntil ?? 'Não deu certo. Tente de novo.' }
  }
}

async function deleteRule(rule: CommissionRule) {
  actionError.value = null
  try {
    await remove.mutateAsync(rule.id)
  } catch (failure) {
    actionError.value = { ruleId: rule.id, message: formErrorsFrom(failure).general ?? 'Não deu certo. Tente de novo.' }
  }
}

const inputClass =
  'h-12 w-full rounded-md border border-input bg-card px-3 text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring'
const smallButton =
  'h-9 rounded-md border border-input px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60'
</script>

<template>
  <div
    class="flex flex-col gap-4 rounded-lg border p-4"
    data-testid="commission-panel"
  >
    <h3 class="font-semibold">
      Comissão de {{ barberName }}
    </h3>

    <div
      v-if="isPending"
      class="h-16 animate-pulse rounded-md bg-muted"
      aria-label="Carregando as regras de comissão"
    />
    <div
      v-else-if="isError"
      class="flex flex-col gap-2"
    >
      <p>Não foi possível carregar as regras de comissão.</p>
      <button
        type="button"
        :class="[smallButton, 'self-start']"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </div>
    <p
      v-else-if="!rules?.length"
      class="text-sm text-muted-foreground"
    >
      Nenhuma regra ainda. Sem regra vigente, a comissão do atendimento sai como R$ 0, marcada "sem regra".
    </p>
    <CommissionRuleList
      v-else
      :rules="rules"
    >
      <template #actions="{ rule }">
        <div
          v-if="rule.status !== 'ended'"
          class="flex flex-wrap items-end gap-2"
        >
          <template v-if="ending?.ruleId === rule.id">
            <label class="flex flex-col gap-1 text-sm font-semibold">
              Encerrar em
              <input
                v-model="ending.validUntil"
                type="date"
                :min="todaySaoPaulo()"
                class="h-9 rounded-md border border-input bg-card px-2 font-normal focus-visible:outline-2 focus-visible:outline-ring"
              >
            </label>
            <button
              type="button"
              :class="smallButton"
              :disabled="end.isPending.value"
              @click="confirmEnd(rule)"
            >
              Confirmar
            </button>
            <button
              type="button"
              :class="smallButton"
              @click="ending = null"
            >
              Cancelar
            </button>
          </template>
          <template v-else>
            <button
              type="button"
              :class="smallButton"
              :aria-label="`Encerrar regra ${rule.service?.name ?? 'geral'}`"
              @click="ending = { ruleId: rule.id, validUntil: todaySaoPaulo() }"
            >
              Encerrar
            </button>
            <button
              v-if="rule.status === 'scheduled'"
              type="button"
              :class="smallButton"
              :aria-label="`Excluir regra ${rule.service?.name ?? 'geral'}`"
              :disabled="remove.isPending.value"
              @click="deleteRule(rule)"
            >
              Excluir
            </button>
          </template>
        </div>
        <p
          v-if="actionError?.ruleId === rule.id"
          role="alert"
          class="text-sm text-destructive"
        >
          {{ actionError.message }}
        </p>
      </template>
    </CommissionRuleList>

    <form
      class="flex flex-col gap-4 border-t pt-4"
      aria-label="Nova regra de comissão"
      novalidate
      @submit.prevent="submit"
    >
      <h4 class="font-semibold">
        Nova regra
      </h4>

      <fieldset class="flex flex-col gap-2">
        <legend
          :id="ids.kind"
          class="mb-2 text-sm font-semibold"
        >
          Tipo
        </legend>
        <div class="grid grid-cols-3 gap-2">
          <label
            v-for="kind in kinds"
            :key="kind.value"
            class="flex h-11 cursor-pointer items-center justify-center rounded-md border border-input px-2 text-sm font-semibold has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
          >
            <input
              v-model="form.kind"
              type="radio"
              name="commission-kind"
              :value="kind.value"
              class="sr-only"
            >
            {{ kind.label }}
          </label>
        </div>
      </fieldset>

      <div class="flex flex-col gap-1.5">
        <label
          :for="ids.scope"
          class="text-sm font-semibold"
        >Vale para</label>
        <select
          :id="ids.scope"
          v-model="form.serviceId"
          :class="inputClass"
        >
          <option value="">
            Todos os serviços (geral)
          </option>
          <option
            v-for="service in activeServices"
            :key="service.id"
            :value="service.id"
          >
            {{ service.name }}
          </option>
        </select>
        <p class="text-sm text-muted-foreground">
          A regra de um serviço vale no lugar da geral para aquele serviço.
        </p>
        <p
          v-if="errors.fields.serviceId"
          class="text-sm text-destructive"
        >
          {{ errors.fields.serviceId }}
        </p>
      </div>

      <TextField
        v-if="form.kind === 'percentage'"
        v-model="form.percent"
        label="Percentual (%)"
        inputmode="decimal"
        placeholder="40"
        hint="Até duas casas, ex.: 42,5."
        :error="errors.fields.percentageBp"
      />
      <TextField
        v-else-if="form.kind === 'fixed'"
        v-model="form.fixed"
        label="Valor por atendimento (R$)"
        inputmode="decimal"
        placeholder="15,00"
        :error="errors.fields.fixedCents"
      />
      <fieldset
        v-else
        class="flex flex-col gap-3"
      >
        <legend class="mb-1 text-sm font-semibold">
          Faixas sobre o faturamento do mês
        </legend>
        <p class="text-sm text-muted-foreground">
          Cada parte do faturamento recebe o percentual da faixa em que cai (como no imposto de renda).
        </p>
        <div
          v-for="(row, index) in form.tiers"
          :key="index"
          class="grid grid-cols-[1fr_1fr_auto] items-end gap-2"
        >
          <TextField
            v-if="index < form.tiers.length - 1"
            v-model="row.upTo"
            :label="`Faixa ${index + 1}: até (R$)`"
            inputmode="decimal"
            placeholder="3.000,00"
          />
          <p
            v-else
            class="pb-3 text-sm font-semibold"
          >
            Acima disso
          </p>
          <TextField
            v-model="row.percent"
            :label="`Faixa ${index + 1}: %`"
            inputmode="decimal"
            placeholder="40"
          />
          <button
            v-if="index < form.tiers.length - 1 && form.tiers.length > 2"
            type="button"
            :class="[smallButton, 'mb-1.5']"
            :aria-label="`Remover faixa ${index + 1}`"
            @click="removeTier(index)"
          >
            Remover
          </button>
          <span v-else />
        </div>
        <button
          type="button"
          :class="[smallButton, 'self-start']"
          :disabled="form.tiers.length >= 10"
          @click="addTier"
        >
          Adicionar faixa
        </button>
        <p
          v-if="errors.fields.tiers"
          class="text-sm text-destructive"
        >
          {{ errors.fields.tiers }}
        </p>
      </fieldset>

      <div class="grid grid-cols-2 gap-3">
        <div class="flex flex-col gap-1.5">
          <label
            :for="ids.from"
            class="text-sm font-semibold"
          >Começa em</label>
          <input
            :id="ids.from"
            v-model="form.validFrom"
            type="date"
            :min="todaySaoPaulo()"
            :class="inputClass"
          >
          <p
            v-if="errors.fields.validFrom"
            class="text-sm text-destructive"
          >
            {{ errors.fields.validFrom }}
          </p>
        </div>
        <div class="flex flex-col gap-1.5">
          <label
            :for="ids.until"
            class="text-sm font-semibold"
          >Termina em (opcional)</label>
          <input
            :id="ids.until"
            v-model="form.validUntil"
            type="date"
            :min="form.validFrom"
            :class="inputClass"
          >
          <p
            v-if="errors.fields.validUntil"
            class="text-sm text-destructive"
          >
            {{ errors.fields.validUntil }}
          </p>
        </div>
      </div>

      <p
        v-if="errors.general"
        role="alert"
        class="text-sm text-destructive"
      >
        {{ errors.general }}
      </p>
      <p
        v-if="saved"
        role="status"
        class="text-sm font-semibold"
      >
        {{ saved }}
      </p>
      <button
        type="submit"
        class="h-11 rounded-md bg-primary px-4 font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
        :disabled="create.isPending.value"
      >
        {{ create.isPending.value ? 'Criando regra…' : 'Criar regra' }}
      </button>
    </form>
  </div>
</template>
