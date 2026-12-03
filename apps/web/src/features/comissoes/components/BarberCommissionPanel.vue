<script setup lang="ts">
import { ref } from 'vue'
import type { CommissionActivation } from '@shavey/contracts'
import { formErrorsFrom } from '@/features/conta/form-errors'
import { todaySaoPaulo } from '@/lib/dates'
import { useCommissionActivations, useCommissionMutations } from '../queries'
import ActivationList from './ActivationList.vue'
import CommissionEntries from './CommissionEntries.vue'

/**
 * Comissão de um barbeiro, na Equipe (R18a; ADR-0025). O gerente vê as ativações e pode encerrar
 * antes do fim previsto; para mudar a comissão, ativa outra regra do catálogo (seção Comissões).
 */
const props = defineProps<{ barbershopId: string; membershipId: string; barberName: string }>()

const { data: activations, isPending, isError, refetch } = useCommissionActivations(
  () => props.barbershopId,
  () => props.membershipId,
)
const { end } = useCommissionMutations(() => props.barbershopId)

const ending = ref<{ activationId: string; endsOn: string } | null>(null)
const actionError = ref<{ activationId: string; message: string } | null>(null)

async function confirmEnd(activation: CommissionActivation) {
  if (!ending.value) return
  actionError.value = null
  try {
    await end.mutateAsync({ activationId: activation.id, endsOn: ending.value.endsOn })
    ending.value = null
  } catch (failure) {
    const { general, fields } = formErrorsFrom(failure)
    actionError.value = { activationId: activation.id, message: general ?? fields.endsOn ?? 'Não deu certo. Tente de novo.' }
  }
}

const smallButton =
  'h-9 rounded-md border border-input px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60'
</script>

<template>
  <div
    class="flex flex-col gap-3 rounded-lg border p-4"
    data-testid="barber-commission"
  >
    <h3 class="font-semibold">
      Comissão de {{ barberName }}
    </h3>

    <div
      v-if="isPending"
      class="h-16 animate-pulse rounded-md bg-muted"
      aria-label="Carregando a comissão"
    />
    <div
      v-else-if="isError"
      class="flex flex-col gap-2"
    >
      <p>Não foi possível carregar a comissão.</p>
      <button
        type="button"
        :class="[smallButton, 'self-start']"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </div>
    <p
      v-else-if="!activations?.length"
      class="text-sm text-muted-foreground"
    >
      Sem comissão ativada. Em Comissões, ative uma regra do catálogo para este barbeiro. Sem regra vigente, o
      atendimento sai com comissão de R$ 0,00, marcada "sem regra".
    </p>
    <ActivationList
      v-else
      :activations="activations"
    >
      <template #actions="{ activation }">
        <div
          v-if="activation.status !== 'ended'"
          class="flex flex-wrap items-end gap-2"
        >
          <template v-if="ending?.activationId === activation.id">
            <label class="flex flex-col gap-1 text-sm font-semibold">
              Encerrar em
              <input
                v-model="ending.endsOn"
                type="date"
                :min="todaySaoPaulo()"
                class="h-9 rounded-md border border-input bg-card px-2 font-normal focus-visible:outline-2 focus-visible:outline-ring"
              >
            </label>
            <button
              type="button"
              :class="smallButton"
              :disabled="end.isPending.value"
              @click="confirmEnd(activation)"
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
          <button
            v-else
            type="button"
            :class="smallButton"
            :aria-label="`Encerrar ${activation.rule.name} de ${barberName}`"
            @click="ending = { activationId: activation.id, endsOn: todaySaoPaulo() }"
          >
            Encerrar
          </button>
        </div>
        <p
          v-if="actionError?.activationId === activation.id"
          role="alert"
          class="text-sm text-destructive"
        >
          {{ actionError.message }}
        </p>
      </template>
    </ActivationList>
    <CommissionEntries
      class="border-t pt-3"
      :barbershop-id="barbershopId"
      :membership-id="membershipId"
    />
  </div>
</template>
