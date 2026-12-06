<script setup lang="ts">
import { computed, reactive, shallowRef, useId } from 'vue'
import { useRouter } from 'vue-router'
import { BRAZILIAN_STATES, asBrazilianState, createBarbershopRequestSchema } from '@shavey/contracts'
import type * as Ibge from '@shavey/contracts/ibge'
import AppShell from '@/components/AppShell.vue'
import ComboboxField from '@/components/ComboboxField.vue'
import TextField from '@/components/TextField.vue'
import { useFormErrors } from '@/features/conta/form-errors'
import { cepMask } from '@/lib/masks'
import { useCreateBarbershop } from '../queries'
import { useCepAutofill } from '../use-cep-autofill'

const router = useRouter()
const create = useCreateBarbershop()
const alsoBarberId = useId()

const form = reactive({
  name: '',
  cep: '',
  addressLine: '',
  number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
  alsoBarber: false,
})
// Mesmo contrato da API: CEP e UF errados aparecem no campo sem ida ao servidor (CA6).
const { errors, validateAll, setFromRequest, clearIfValid, setError } = useFormErrors(createBarbershopRequestSchema)

// Municípios do IBGE (~85 KB) só nesta tela, num pedaço à parte do pacote (ADR-0021).
// Se não carregar, a cidade fica livre e a API confere com a UF.
const ibge = shallowRef<typeof Ibge | null>(null)
const ibgeLoaded = import('@shavey/contracts/ibge').then(
  (module) => (ibge.value = module),
  () => null,
)

const selectedState = computed(() => asBrazilianState(form.state))
const cityOptions = computed(() => (ibge.value && selectedState.value ? ibge.value.citiesOf(selectedState.value) : []))
const cityEmptyText = computed(() => {
  if (!selectedState.value) return 'Escolha a UF primeiro.'
  if (!ibge.value) return 'Carregando cidades…'
  return `Nenhuma cidade de ${selectedState.value} com esse nome.`
})

/** Trocar a UF limpa a cidade (R5). Só na escolha da pessoa: o CEP preenche as duas juntas. */
function chooseState(state: string) {
  if (asBrazilianState(state) !== selectedState.value) form.city = ''
  form.state = state
}

/** Cidade fora da UF vira erro no campo (R5, R7); a que bate fica com o nome oficial. */
async function cityMatchesState(): Promise<boolean> {
  const list = await ibgeLoaded
  const state = asBrazilianState(form.state)
  if (!list || !state || form.city.trim() === '') return true
  const official = list.officialCity(state, form.city)
  if (official === null) {
    setError('city', list.cityNotInStateMessage(state))
    return false
  }
  if (official !== form.city) form.city = official
  return true
}

async function checkCity() {
  if (await cityMatchesState()) clearIfValid('city', form.city)
}

// Endereço pelo CEP (#21): só ajuda de preenchimento; a validação continua a mesma.
const cep = useCepAutofill(form, async (fields) => {
  fields.forEach((field) => clearIfValid(field, form[field]))
  // Cidade do ViaCEP fora da lista do IBGE fica aberta, com o erro, para a pessoa escolher (R7).
  if (fields.includes('city') && !(await cityMatchesState())) cep.unlock('city')
})
const cepNotice = computed(() => {
  if (cep.status.value === 'not_found') return 'CEP não encontrado. Confira o número ou preencha o endereço abaixo.'
  if (cep.status.value === 'failed') return 'Não foi possível buscar o CEP agora. Preencha o endereço abaixo.'
  return undefined
})

async function submit() {
  const valid = validateAll(form)
  const cityOk = await cityMatchesState()
  if (!valid || !cityOk) return
  try {
    const created = await create.mutateAsync(form)
    await router.push({ name: 'barbershop', params: { barbershopId: created.barbershop.id } })
  } catch (error) {
    setFromRequest(error, form)
  }
}
</script>

<template>
  <AppShell>
    <div class="flex flex-col gap-6">
      <div class="flex flex-col gap-2">
        <h1 class="font-display text-[2rem] font-extrabold leading-tight tracking-[-0.02em]">
          Criar barbearia
        </h1>
        <p class="text-muted-foreground">
          Você vira gerente dela. Depois cadastra os serviços e chama a equipe.
        </p>
      </div>

      <form
        class="flex flex-col gap-5 rounded-xl border bg-card p-5"
        novalidate
        @submit.prevent="submit"
      >
        <TextField
          v-model="form.name"
          label="Nome da barbearia"
          autocomplete="organization"
          :error="errors.fields.name"
          @blur="clearIfValid('name', form.name)"
        />
        <TextField
          v-model="form.cep"
          label="CEP"
          inputmode="numeric"
          autocomplete="postal-code"
          placeholder="01310-100"
          :mask="cepMask"
          :busy="cep.loading.value"
          :hint="cep.loading.value ? 'Buscando endereço…' : 'O endereço é preenchido pelo CEP.'"
          :error="errors.fields.cep ?? cepNotice"
          @blur="clearIfValid('cep', form.cep)"
        />
        <TextField
          v-model="form.addressLine"
          :readonly="cep.isLocked('addressLine')"
          label="Logradouro"
          autocomplete="address-line1"
          :error="errors.fields.addressLine"
          @blur="clearIfValid('addressLine', form.addressLine)"
        />
        <div class="grid grid-cols-2 gap-4">
          <TextField
            v-model="form.number"
            label="Número"
            :error="errors.fields.number"
            @blur="clearIfValid('number', form.number)"
          />
          <TextField
            v-model="form.complement"
            label="Complemento"
            autocomplete="address-line2"
            hint="Opcional."
            :error="errors.fields.complement"
            @blur="clearIfValid('complement', form.complement)"
          />
        </div>
        <TextField
          v-model="form.neighborhood"
          :readonly="cep.isLocked('neighborhood')"
          label="Bairro"
          :error="errors.fields.neighborhood"
          @blur="clearIfValid('neighborhood', form.neighborhood)"
        />
        <div class="grid grid-cols-[6.5rem_1fr] gap-4">
          <ComboboxField
            :model-value="form.state"
            :options="BRAZILIAN_STATES"
            :readonly="cep.isLocked('state')"
            match-on-blur
            label="UF"
            autocomplete="address-level1"
            placeholder="SP"
            empty-text="Nenhuma UF com essa sigla."
            :error="errors.fields.state"
            @update:model-value="chooseState"
            @blur="clearIfValid('state', form.state)"
          />
          <ComboboxField
            v-model="form.city"
            :options="cityOptions"
            :readonly="cep.isLocked('city')"
            match-on-blur
            label="Cidade"
            autocomplete="address-level2"
            :empty-text="cityEmptyText"
            :error="errors.fields.city"
            @select="checkCity"
            @blur="checkCity"
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <div class="flex items-start gap-3">
            <input
              :id="alsoBarberId"
              v-model="form.alsoBarber"
              type="checkbox"
              class="mt-0.5 size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              :aria-invalid="errors.fields.alsoBarber ? 'true' : undefined"
              :aria-describedby="`${alsoBarberId}-msg`"
              @change="clearIfValid('alsoBarber', form.alsoBarber)"
            >
            <label
              :for="alsoBarberId"
              class="font-semibold"
            >Eu também atendo</label>
          </div>
          <p
            :id="`${alsoBarberId}-msg`"
            class="pl-8 text-sm"
            :class="errors.fields.alsoBarber ? 'text-destructive' : 'text-muted-foreground'"
          >
            {{ errors.fields.alsoBarber ?? 'Você também fica como barbeiro desta barbearia.' }}
          </p>
        </div>

        <p
          v-if="errors.general"
          role="alert"
          class="text-sm text-destructive"
        >
          {{ errors.general }}
        </p>
        <button
          type="submit"
          class="h-13 rounded-md bg-primary px-4 font-display text-lg font-extrabold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
          :disabled="create.isPending.value"
        >
          {{ create.isPending.value ? 'Criando barbearia…' : 'Criar barbearia' }}
        </button>
      </form>
    </div>
  </AppShell>
</template>
