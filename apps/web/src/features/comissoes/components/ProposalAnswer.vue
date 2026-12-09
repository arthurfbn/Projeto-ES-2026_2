<script setup lang="ts">
import { ref } from 'vue'
import { formErrorsFrom } from '@/features/conta/form-errors'
import { useAnswerCommissionProposal } from '../queries'

/** R18b: Aceitar (passa a valer) ou Recusar (segue na comissão atual) uma proposta de comissão. */
const props = defineProps<{ activationId: string }>()
const answer = useAnswerCommissionProposal()
const error = ref<string | null>(null)

async function respond(accept: boolean) {
  error.value = null
  try {
    await answer.mutateAsync({ activationId: props.activationId, accept })
  } catch (failure) {
    error.value = formErrorsFrom(failure).general ?? 'Não deu certo. Tente de novo.'
  }
}

const button =
  'h-10 rounded-md px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60'
</script>

<template>
  <div class="flex flex-col gap-1">
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        :class="[button, 'bg-primary text-primary-foreground']"
        :disabled="answer.isPending.value"
        @click="respond(true)"
      >
        Aceitar
      </button>
      <button
        type="button"
        :class="[button, 'border border-input']"
        :disabled="answer.isPending.value"
        @click="respond(false)"
      >
        Recusar
      </button>
    </div>
    <p
      v-if="error"
      role="alert"
      class="text-sm text-destructive"
    >
      {{ error }}
    </p>
  </div>
</template>
