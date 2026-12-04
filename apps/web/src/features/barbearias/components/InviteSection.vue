<script setup lang="ts">
import { computed, reactive, ref, useId } from 'vue'
import {
  createGigInvitationRequestSchema,
  createInvitationRequestSchema,
  type AnyInvitationKind,
  type GigTerms,
} from '@shavey/contracts'
import TextField from '@/components/TextField.vue'
import { useCommissionCatalog } from '@/features/comissoes/queries'
import { formErrorsFrom, useFormErrors } from '@/features/conta/form-errors'
import { formatDayMonth, formatIsoDate, todaySaoPaulo } from '@/lib/dates'
import { minutesToTime, timeToMinutes } from '@/lib/weekly-windows'
import { useCancelInvitation, useInviteToBarbershop, useInviteToGig, useSentInvitations } from '../queries'

const props = defineProps<{ barbershopId: string }>()

const invite = useInviteToBarbershop(() => props.barbershopId)
const inviteGig = useInviteToGig(() => props.barbershopId)
// R13: pendentes enviados, para acompanhar e cancelar.
const { data: pending, isError: pendingFailed, refetch: refetchPending } = useSentInvitations(() => props.barbershopId)
const cancel = useCancelInvitation(() => props.barbershopId)
const cancelError = ref<string | null>(null)

async function cancelInvitation(id: string) {
  cancelError.value = null
  try {
    await cancel.mutateAsync(id)
  } catch (error) {
    cancelError.value = formErrorsFrom(error).general ?? 'Não foi possível cancelar o convite. Tente de novo.'
  }
}

/** "Diária · 12/12, 09:00–18:00 · Diária 40%". */
const gigLabel = (gig: GigTerms) =>
  `Diária · ${formatIsoDate(gig.date).slice(0, 5)}, ${minutesToTime(gig.startMinute)}–${minutesToTime(gig.endMinute)} · ${gig.ruleName}`

const roleLabel = (kind: AnyInvitationKind, isExclusive: boolean, gig: GigTerms | null) => {
  if (gig) return gigLabel(gig)
  if (kind === 'manager') return 'Gerente'
  return isExclusive ? 'Barbeiro · vínculo exclusivo' : 'Barbeiro'
}
const exclusiveId = useId()
const gigHintId = useId()

const kinds: Array<{ value: AnyInvitationKind; label: string }> = [
  { value: 'barber', label: 'Barbeiro' },
  { value: 'manager', label: 'Gerente' },
  { value: 'gig', label: 'Diária' },
]

const blank = () => ({
  email: '',
  kind: 'barber' as AnyInvitationKind,
  isExclusive: false,
  date: '',
  start: '09:00',
  end: '18:00',
  commissionRuleId: '',
})
const form = reactive(blank())
const sent = ref<string | null>(null)

// Mesmo contrato da API: e-mail inválido aparece no campo sem ida ao servidor.
const { errors, validateAll, setFromRequest, clearIfValid } = useFormErrors(createInvitationRequestSchema)
const gigForm = useFormErrors(createGigInvitationRequestSchema)
const gigErrors = gigForm.errors
const shownErrors = computed(() => (form.kind === 'gig' ? gigErrors.value : errors.value))
const submitting = computed(() => invite.isPending.value || inviteGig.isPending.value)

// R17 (ADR-0026): a regra da diária vem do catálogo e precisa valer no dia da semana da data.
const { data: rules } = useCommissionCatalog(() => props.barbershopId)
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()
const rulesForDate = computed(() =>
  (rules.value ?? []).filter(
    (rule) => !form.date || rule.weekdays.length === 0 || rule.weekdays.includes(weekdayOf(form.date)),
  ),
)
const today = todaySaoPaulo()
const periodError = computed(
  () => gigErrors.value.fields.date ?? gigErrors.value.fields.startMinute ?? gigErrors.value.fields.endMinute,
)

function clearEmail() {
  if (form.kind === 'gig') gigForm.clearIfValid('email', form.email)
  else clearIfValid('email', form.email)
}

/** Exclusividade só existe no convite de barbeiro (R10). */
const toRequest = () => ({ email: form.email, kind: form.kind, isExclusive: form.kind === 'barber' && form.isExclusive })

const toGigRequest = () => ({
  email: form.email,
  date: form.date,
  startMinute: timeToMinutes(form.start),
  endMinute: timeToMinutes(form.end),
  commissionRuleId: form.commissionRuleId,
})

async function submitGig() {
  const request = toGigRequest()
  if (!gigForm.validateAll(request)) return
  try {
    const invitation = await inviteGig.mutateAsync(createGigInvitationRequestSchema.parse(request))
    sent.value = `Convite de diária enviado para ${form.email.trim()}. Vale até ${formatDayMonth(invitation.expiresAt)}.`
    Object.assign(form, blank())
  } catch (error) {
    gigForm.setFromRequest(error, request)
  }
}

async function submit() {
  sent.value = null
  if (form.kind === 'gig') return submitGig()
  const request = toRequest()
  if (!validateAll(request)) return
  try {
    const invitation = await invite.mutateAsync(createInvitationRequestSchema.parse(request))
    const role = invitation.kind === 'barber' ? 'barbeiro' : 'gerente'
    sent.value = `Convite de ${role} enviado para ${form.email.trim()}. Vale até ${formatDayMonth(invitation.expiresAt)}.`
    Object.assign(form, blank())
  } catch (error) {
    setFromRequest(error, request)
  }
}

const inputClass =
  'h-11 w-full rounded-md border border-input bg-card px-2 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring'
</script>

<template>
  <section
    class="flex flex-col gap-4 rounded-xl border bg-card p-5"
    aria-labelledby="invite-title"
  >
    <div class="flex flex-col gap-1">
      <h2
        id="invite-title"
        class="font-display text-2xl font-extrabold"
      >
        Convites
      </h2>
      <p class="text-sm text-muted-foreground">
        Convide quem já tem conta no Shavey. A pessoa entra na equipe quando aceitar.
      </p>
    </div>

    <form
      class="flex flex-col gap-4"
      aria-label="Convidar para a equipe"
      novalidate
      @submit.prevent="submit"
    >
      <TextField
        v-model="form.email"
        label="E-mail de quem você quer convidar"
        type="email"
        autocomplete="off"
        :error="shownErrors.fields.email"
        @blur="clearEmail"
      />

      <fieldset class="flex flex-col gap-2">
        <legend class="mb-2 font-semibold">
          Convidar como
        </legend>
        <div class="flex gap-3">
          <label
            v-for="kind in kinds"
            :key="kind.value"
            class="flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-input px-4 font-semibold has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
          >
            <input
              v-model="form.kind"
              type="radio"
              name="invitation-kind"
              :value="kind.value"
              class="sr-only"
            >
            {{ kind.label }}
          </label>
        </div>
      </fieldset>

      <div
        v-if="form.kind === 'barber'"
        class="flex flex-col gap-1.5"
      >
        <div class="flex items-start gap-3">
          <input
            :id="exclusiveId"
            v-model="form.isExclusive"
            type="checkbox"
            class="mt-0.5 size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            :aria-describedby="`${exclusiveId}-msg`"
          >
          <label
            :for="exclusiveId"
            class="font-semibold"
          >Vínculo exclusivo</label>
        </div>
        <p
          :id="`${exclusiveId}-msg`"
          class="pl-8 text-sm text-muted-foreground"
        >
          O barbeiro só atende nesta barbearia enquanto o vínculo estiver ativo.
        </p>
      </div>

      <fieldset
        v-if="form.kind === 'gig'"
        class="flex flex-col gap-3"
        :aria-describedby="gigHintId"
      >
        <legend class="mb-1 font-semibold">
          Diária
        </legend>
        <p
          :id="gigHintId"
          class="text-sm text-muted-foreground"
        >
          Um dia, com início e fim de 15 em 15 minutos. O barbeiro faz todos os serviços ativos, com os preços daqui.
        </p>
        <label class="flex flex-col gap-1 text-sm font-semibold">
          Data
          <input
            v-model="form.date"
            type="date"
            :min="today"
            :class="inputClass"
          >
        </label>
        <div class="grid grid-cols-2 gap-3">
          <label class="flex flex-col gap-1 text-sm font-semibold">
            Início
            <input
              v-model="form.start"
              type="time"
              step="900"
              :class="inputClass"
            >
          </label>
          <label class="flex flex-col gap-1 text-sm font-semibold">
            Fim
            <input
              v-model="form.end"
              type="time"
              step="900"
              :class="inputClass"
            >
          </label>
        </div>
        <p
          v-if="periodError"
          class="text-sm text-destructive"
        >
          {{ periodError }}
        </p>
        <label class="flex flex-col gap-1 text-sm font-semibold">
          Regra de comissão
          <select
            v-model="form.commissionRuleId"
            :class="inputClass"
          >
            <option
              value=""
              disabled
            >
              Escolha uma regra do catálogo
            </option>
            <option
              v-for="rule in rulesForDate"
              :key="rule.id"
              :value="rule.id"
            >
              {{ rule.name }}
            </option>
          </select>
        </label>
        <p
          v-if="rules && !rulesForDate.length"
          class="text-sm text-muted-foreground"
        >
          Nenhuma regra do catálogo vale neste dia. Crie uma em Comissões.
        </p>
        <p
          v-if="gigErrors.fields.commissionRuleId"
          class="text-sm text-destructive"
        >
          {{ gigErrors.fields.commissionRuleId }}
        </p>
      </fieldset>

      <p
        v-if="shownErrors.general"
        role="alert"
        class="text-sm text-destructive"
      >
        {{ shownErrors.general }}
      </p>
      <p
        v-if="sent"
        role="status"
        class="text-sm font-semibold"
      >
        {{ sent }}
      </p>

      <button
        type="submit"
        class="h-11 rounded-md bg-primary px-4 font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
        :disabled="submitting"
      >
        {{ submitting ? 'Enviando convite…' : 'Enviar convite' }}
      </button>
    </form>

    <div
      v-if="pendingFailed"
      class="flex flex-col gap-3 border-t pt-4"
    >
      <p>Não foi possível carregar os convites pendentes.</p>
      <button
        type="button"
        class="h-11 self-start rounded-md border px-4 font-semibold"
        @click="refetchPending()"
      >
        Tentar de novo
      </button>
    </div>

    <div
      v-else-if="pending?.length"
      class="flex flex-col gap-2 border-t pt-4"
    >
      <h3 class="font-semibold">
        Aguardando resposta
      </h3>
      <ul
        class="flex flex-col divide-y divide-border"
        data-testid="sent-invitations"
      >
        <li
          v-for="invitation in pending"
          :key="invitation.id"
          class="flex items-center justify-between gap-3 py-3"
        >
          <div class="flex flex-col">
            <span class="font-semibold">{{ invitation.invitee.name }}</span>
            <span class="text-sm text-muted-foreground">
              {{ roleLabel(invitation.kind, invitation.isExclusive, invitation.gig) }} · vale até {{ formatDayMonth(invitation.expiresAt) }}
            </span>
          </div>
          <button
            type="button"
            class="h-11 shrink-0 rounded-md border border-input px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
            :aria-label="`Cancelar convite de ${invitation.invitee.name}`"
            :disabled="cancel.isPending.value"
            @click="cancelInvitation(invitation.id)"
          >
            Cancelar
          </button>
        </li>
      </ul>
    </div>
    <!-- Fora da lista: se o convite sumir (já recusado, expirado), a mensagem continua. -->
    <p
      v-if="cancelError"
      role="alert"
      class="text-sm text-destructive"
    >
      {{ cancelError }}
    </p>
  </section>
</template>
