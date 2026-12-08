<script setup lang="ts">
import { reactive, ref, useId } from 'vue'
import {
  fieldErrors,
  REVIEW_COMMENT_MAX_LENGTH,
  reviewRequestSchema,
  type Review,
  type ScheduleRole,
} from '@shavey/contracts'
import { formErrorsFrom, type FormErrors } from '@/features/conta/form-errors'
import { useReview } from '../queries'

/**
 * Avaliação do atendimento (R19). No concluído em que a pessoa é cliente e ainda não avaliou:
 * "Avaliar" abre nota de 1 a 5 e comentário opcional. Depois de avaliado, mostra a nota (também
 * para o barbeiro, que vê a do cliente).
 */
const props = defineProps<{ appointmentId: string; role: ScheduleRole; review: Review | null }>()

const { mutateAsync, isPending } = useReview(() => props.appointmentId)
const open = ref(false)
const form = reactive({ rating: '', comment: '' })
const errors = ref<FormErrors>({ fields: {} })
const ids = { comment: useId(), rating: useId() }
const ratings = [1, 2, 3, 4, 5] as const

async function submit() {
  const parsed = reviewRequestSchema.safeParse({
    // Sem nota escolhida, 0: cai na validação "de 1 a 5" (NaN daria a mensagem genérica de tipo).
    rating: Number(form.rating || 0),
    comment: form.comment.trim() || null,
  })
  if (!parsed.success) {
    errors.value = { fields: fieldErrors(parsed.error) }
    return
  }
  errors.value = { fields: {} }
  try {
    await mutateAsync(parsed.data)
    open.value = false
  } catch (failure) {
    errors.value = formErrorsFrom(failure)
  }
}

const smallButton =
  'h-9 rounded-md border border-input px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60'
</script>

<template>
  <div
    v-if="review"
    class="flex flex-col gap-1 border-t pt-2 text-sm"
  >
    <span class="font-semibold">{{ role === 'client' ? 'Sua nota' : 'Nota do cliente' }}: {{ review.rating }} de 5</span>
    <span
      v-if="review.comment"
      class="text-muted-foreground"
    >“{{ review.comment }}”</span>
  </div>

  <template v-else-if="role === 'client'">
    <button
      v-if="!open"
      type="button"
      :class="[smallButton, 'self-start']"
      @click="open = true"
    >
      Avaliar
    </button>
    <form
      v-else
      class="flex flex-col gap-3 border-t pt-3"
      aria-label="Avaliar atendimento"
      novalidate
      @submit.prevent="submit"
    >
      <fieldset class="flex flex-col gap-2">
        <legend
          :id="ids.rating"
          class="mb-1 text-sm font-semibold"
        >
          Nota
        </legend>
        <div class="flex gap-2">
          <label
            v-for="value in ratings"
            :key="value"
            class="flex size-11 cursor-pointer items-center justify-center rounded-md border border-input font-semibold has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
          >
            <input
              v-model="form.rating"
              type="radio"
              :name="ids.rating"
              :value="String(value)"
              class="sr-only"
              :aria-label="`${value} de 5`"
            >
            {{ value }}
          </label>
        </div>
        <p
          v-if="errors.fields.rating"
          class="text-sm text-destructive"
        >
          {{ errors.fields.rating }}
        </p>
      </fieldset>

      <div class="flex flex-col gap-1.5">
        <label
          :for="ids.comment"
          class="text-sm font-semibold"
        >Comentário (opcional)</label>
        <textarea
          :id="ids.comment"
          v-model="form.comment"
          rows="3"
          :maxlength="REVIEW_COMMENT_MAX_LENGTH"
          class="rounded-md border border-input bg-card p-3 text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        />
        <p
          v-if="errors.fields.comment"
          class="text-sm text-destructive"
        >
          {{ errors.fields.comment }}
        </p>
      </div>

      <p
        v-if="errors.general"
        role="alert"
        class="text-sm text-destructive"
      >
        {{ errors.general }}
      </p>
      <div class="flex gap-2">
        <button
          type="submit"
          class="h-9 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
          :disabled="isPending"
        >
          {{ isPending ? 'Enviando…' : 'Enviar avaliação' }}
        </button>
        <button
          type="button"
          :class="smallButton"
          @click="open = false"
        >
          Cancelar
        </button>
      </div>
    </form>
  </template>
</template>
