<script setup lang="ts">
import { computed, reactive, ref, useId } from 'vue'
import {
  createCommissionRuleRequestSchema,
  fieldErrors,
  WEEKDAYS,
  type CreateCommissionRuleRequest,
} from '@shavey/contracts'
import TextField from '@/components/TextField.vue'
import { useServices } from '@/features/barbearias/queries'
import { formErrorsFrom, type FormErrors } from '@/features/conta/form-errors'
import { parseMoneyToCents } from '@/lib/money'
import { parsePercentToBp, WEEK_ORDER } from '../format'

/**
 * Nova regra no catálogo da barbearia (R18; ADR-0025): nome, tipo, escopo, duração e dias da semana
 * (#82). A regra não é editada depois; para mudar, cria-se outra.
 */
const props = defineProps<{ barbershopId: string; save: (input: CreateCommissionRuleRequest) => Promise<unknown> }>()

const { data: services } = useServices(() => props.barbershopId)
const activeServices = computed(() => (services.value ?? []).filter((service) => service.isActive))

const ids = { scope: useId(), duration: useId(), weekday: useId() }
const kinds = [
  { value: 'percentage', label: 'Percentual' },
  { value: 'fixed', label: 'Valor fixo' },
  { value: 'tiered', label: 'Escalonada' },
] as const
type Kind = (typeof kinds)[number]['value']

const blank = () => ({
  name: '',
  kind: 'percentage' as Kind,
  serviceId: '',
  percent: '',
  fixed: '',
  tiers: [
    { upTo: '', percent: '' },
    { upTo: '', percent: '' },
  ],
  hasDuration: false,
  durationDays: '',
  weekdays: [] as number[],
})
const form = reactive(blank())
const errors = ref<FormErrors>({ fields: {} })
const saved = ref<string | null>(null)
const pending = ref(false)

/** O que foi digitado, no formato do contrato (pontos-base, centavos e dias). */
function toRequest(): CreateCommissionRuleRequest {
  const base = {
    name: form.name,
    serviceId: form.serviceId || null,
    durationDays: form.hasDuration ? Number(form.durationDays.trim() || Number.NaN) : null,
    weekdays: [...form.weekdays].sort((a, b) => a - b),
  }
  if (form.kind === 'percentage') return { ...base, kind: 'percentage', percentageBp: parsePercentToBp(form.percent) }
  if (form.kind === 'fixed') return { ...base, kind: 'fixed', fixedCents: parseMoneyToCents(form.fixed) }
  const tiers = form.tiers.map((row, index) => ({
    upToCents: index === form.tiers.length - 1 ? null : parseMoneyToCents(row.upTo),
    percentageBp: parsePercentToBp(row.percent),
  }))
  return { ...base, kind: 'tiered', tiers }
}

async function submit() {
  saved.value = null
  const parsed = createCommissionRuleRequestSchema.safeParse(toRequest())
  if (!parsed.success) {
    errors.value = { fields: fieldErrors(parsed.error) }
    return
  }
  errors.value = { fields: {} }
  pending.value = true
  try {
    await props.save(parsed.data)
    saved.value = `Regra "${parsed.data.name}" criada. Ative-a para os barbeiros na lista acima.`
    Object.assign(form, blank())
  } catch (failure) {
    errors.value = formErrorsFrom(failure)
  } finally {
    pending.value = false
  }
}

const addTier = () => form.tiers.splice(form.tiers.length - 1, 0, { upTo: '', percent: '' })
const removeTier = (index: number) => form.tiers.splice(index, 1)

const inputClass =
  'h-12 w-full rounded-md border border-input bg-card px-3 text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring'
const smallButton =
  'h-9 rounded-md border border-input px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60'
</script>

<template>
  <form
    class="flex flex-col gap-4 border-t pt-4"
    aria-label="Nova regra de comissão"
    novalidate
    @submit.prevent="submit"
  >
    <h3 class="font-semibold">
      Nova regra
    </h3>

    <TextField
      v-model="form.name"
      label="Nome da regra"
      placeholder="Padrão 40%"
      hint="Como ela aparece no catálogo, ex.: “Fim de ano 50%”."
      :error="errors.fields.name"
    />

    <fieldset class="flex flex-col gap-2">
      <legend class="mb-2 text-sm font-semibold">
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
          Todos os serviços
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

    <div class="flex flex-col gap-1.5">
      <div class="flex items-start gap-3">
        <input
          :id="ids.duration"
          v-model="form.hasDuration"
          type="checkbox"
          class="mt-0.5 size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
        <label
          :for="ids.duration"
          class="font-semibold"
        >Dura um período</label>
      </div>
      <p class="pl-8 text-sm text-muted-foreground">
        Sem marcar, a regra vale até ser encerrada. Marcando, cada ativação dura os dias que você definir e depois a
        comissão anterior volta sozinha.
      </p>
    </div>
    <TextField
      v-if="form.hasDuration"
      v-model="form.durationDays"
      label="Duração (dias)"
      inputmode="numeric"
      placeholder="31"
      :error="errors.fields.durationDays"
    />

    <fieldset class="flex flex-col gap-2">
      <legend class="mb-1 text-sm font-semibold">
        Dias da semana
      </legend>
      <p class="text-sm text-muted-foreground">
        Sem marcar, vale todos os dias. Marcando, a regra só vale nesses dias, ex.: “Terça 50%” para um dia fraco;
        nos outros, segue a comissão de sempre.
      </p>
      <div class="grid grid-cols-4 gap-2 sm:grid-cols-7">
        <div
          v-for="day in WEEK_ORDER"
          :key="day"
          class="relative"
        >
          <input
            :id="`${ids.weekday}-${day}`"
            v-model="form.weekdays"
            type="checkbox"
            :value="day"
            class="peer sr-only"
          >
          <label
            :for="`${ids.weekday}-${day}`"
            class="flex h-11 cursor-pointer items-center justify-center rounded-md border border-input px-1 text-sm font-semibold peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
          >{{ WEEKDAYS[day] }}</label>
        </div>
      </div>
      <p
        v-if="errors.fields.weekdays"
        class="text-sm text-destructive"
      >
        {{ errors.fields.weekdays }}
      </p>
    </fieldset>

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
      :disabled="pending"
    >
      {{ pending ? 'Criando regra…' : 'Criar regra' }}
    </button>
  </form>
</template>
