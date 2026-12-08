<script setup lang="ts">
import { computed, ref } from 'vue'
import { leaveConfirmationErrorSchema, type GigConflict, type ReceivedInvitation } from '@shavey/contracts'
import { useMe } from '@/features/conta/queries'
import { formErrorsFrom } from '@/features/conta/form-errors'
import { formatDayMonth, formatIsoDate, formatTime } from '@/lib/dates'
import { ApiError } from '@/lib/http'
import { minutesToTime } from '@/lib/weekly-windows'
import { useAcceptInvitation, useDeclineInvitation, useGigConflicts, useReceivedInvitations } from '../queries'

const { data: me } = useMe()
const { data: invitations, isError, refetch } = useReceivedInvitations(computed(() => Boolean(me.value)))
const accept = useAcceptInvitation()
const decline = useDeclineInvitation()

const errorMessage = ref<string | null>(null)
const doneMessage = ref<string | null>(null)
/** R14c: convite exclusivo esperando o barbeiro confirmar de quais barbearias sai. */
const leaving = ref<{ invitationId: string; barbershops: string[] } | null>(null)
/** R18: diária que cruza a agenda em outras barbearias, esperando o barbeiro decidir. */
const conflicts = ref<{ invitationId: string; list: GigConflict[] } | null>(null)
const checkConflicts = useGigConflicts()

const busy = computed(() => accept.isPending.value || decline.isPending.value || checkConflicts.isPending.value)

function describe(invitation: ReceivedInvitation): string {
  if (invitation.gig) {
    const { date, startMinute, endMinute, ruleName } = invitation.gig
    return `Diária · ${formatIsoDate(date).slice(0, 5)}, ${minutesToTime(startMinute)}–${minutesToTime(endMinute)} · comissão: ${ruleName}`
  }
  if (invitation.kind === 'manager') return 'Gerente'
  return invitation.isExclusive ? 'Barbeiro · vínculo exclusivo' : 'Barbeiro'
}

const timeRange = (interval: { startsAt: string; endsAt: string }) =>
  `${formatTime(interval.startsAt)}–${formatTime(interval.endsAt)}`

/** "A", "A e B", "A, B e C". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`
}

function reset() {
  errorMessage.value = null
  doneMessage.value = null
}

function showError(error: unknown, fallback: string) {
  errorMessage.value = formErrorsFrom(error).general ?? fallback
  // Expirado ou já respondido: a lista é recarregada e o convite some.
  if (error instanceof ApiError && error.status === 409) void refetch()
}

/** Diária: antes de aceitar, mostra o que cruza a agenda em outras barbearias (tela de conflitos, R18). */
async function startAccepting(invitation: ReceivedInvitation) {
  if (invitation.kind !== 'gig') return acceptInvitation(invitation)
  reset()
  let list: GigConflict[]
  try {
    list = await checkConflicts.mutateAsync(invitation.id)
  } catch (error) {
    return showError(error, 'Não foi possível conferir a sua agenda. Tente de novo.')
  }
  if (list.length === 0) return acceptInvitation(invitation)
  conflicts.value = { invitationId: invitation.id, list }
}

/** Aceitar fica no Início: o cartão novo aparece no carrossel certo (ADR-0022). */
async function acceptInvitation(invitation: ReceivedInvitation, options: { confirmLeave?: boolean; closeConflicts?: boolean } = {}) {
  reset()
  try {
    const accepted = await accept.mutateAsync({ invitationId: invitation.id, ...options })
    leaving.value = null
    conflicts.value = null
    const where = accepted.kind === 'manager' ? 'Minhas barbearias' : 'Meus vínculos'
    doneMessage.value =
      accepted.kind === 'gig'
        ? `Diária aceita. ${invitation.barbershopName} já está em Meus vínculos.`
        : `Convite aceito. ${invitation.barbershopName} já está em ${where}.`
  } catch (error) {
    const confirmation = error instanceof ApiError ? leaveConfirmationErrorSchema.safeParse(error.body) : null
    if (confirmation?.success) {
      leaving.value = { invitationId: invitation.id, barbershops: confirmation.data.barbershops.map((shop) => shop.name) }
      return
    }
    leaving.value = null
    showError(error, 'Não foi possível aceitar o convite. Tente de novo.')
  }
}

async function declineInvitation(invitation: ReceivedInvitation) {
  reset()
  leaving.value = null
  conflicts.value = null
  try {
    await decline.mutateAsync(invitation.id)
    doneMessage.value = `Convite de ${invitation.barbershopName} recusado.`
  } catch (error) {
    showError(error, 'Não foi possível recusar o convite. Tente de novo.')
  }
}
</script>

<template>
  <!-- Só aparece com sessão e quando há algo a mostrar (ADR-0018: o convidado vê os pendentes ao entrar). -->
  <section
    v-if="me && (isError || invitations?.length)"
    class="flex flex-col gap-4 rounded-xl border bg-card p-5"
    aria-labelledby="invitations-title"
  >
    <h2
      id="invitations-title"
      class="font-display text-2xl font-extrabold"
    >
      Convites
    </h2>

    <div
      v-if="isError"
      class="flex flex-col gap-3"
    >
      <p>Não foi possível carregar seus convites.</p>
      <button
        type="button"
        class="h-11 self-start rounded-md border px-4 font-semibold"
        @click="refetch()"
      >
        Tentar de novo
      </button>
    </div>

    <ul
      v-else
      class="flex flex-col divide-y divide-border"
      data-testid="invitation-list"
    >
      <li
        v-for="invitation in invitations"
        :key="invitation.id"
        class="flex flex-col gap-3 py-3"
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-col">
            <span class="font-semibold">{{ invitation.barbershopName }}</span>
            <span class="text-sm text-muted-foreground">
              {{ describe(invitation) }} · vale até {{ formatDayMonth(invitation.expiresAt) }}
            </span>
          </div>
          <div class="flex shrink-0 gap-2">
            <button
              type="button"
              class="h-11 rounded-md border border-input px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
              :aria-label="`Recusar convite de ${invitation.barbershopName}`"
              :disabled="busy"
              @click="declineInvitation(invitation)"
            >
              Recusar
            </button>
            <button
              type="button"
              class="h-11 rounded-md bg-primary px-4 font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
              :aria-label="`Aceitar convite de ${invitation.barbershopName}`"
              :disabled="busy"
              @click="startAccepting(invitation)"
            >
              Aceitar
            </button>
          </div>
        </div>

        <div
          v-if="leaving?.invitationId === invitation.id"
          role="alertdialog"
          aria-labelledby="leave-title"
          aria-describedby="leave-text"
          class="flex flex-col gap-3 rounded-lg border border-input bg-muted p-4"
          data-testid="leave-confirmation"
        >
          <p
            id="leave-title"
            class="font-semibold"
          >
            Este vínculo é exclusivo.
          </p>
          <p id="leave-text">
            Para aceitar, você sai de {{ joinNames(leaving.barbershops) }}: seus vínculos lá ficam inativos.
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="h-11 rounded-md bg-primary px-4 font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
              :disabled="busy"
              @click="acceptInvitation(invitation, { confirmLeave: true })"
            >
              Sair e aceitar
            </button>
            <button
              type="button"
              class="h-11 rounded-md border border-input bg-card px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              @click="leaving = null"
            >
              Agora não
            </button>
          </div>
        </div>

        <div
          v-if="conflicts?.invitationId === invitation.id"
          role="alertdialog"
          aria-labelledby="conflicts-title"
          aria-describedby="conflicts-text"
          class="flex flex-col gap-3 rounded-lg border border-input bg-muted p-4"
          data-testid="gig-conflicts"
        >
          <p
            id="conflicts-title"
            class="font-semibold"
          >
            A diária cruza a sua agenda em outra barbearia.
          </p>
          <p id="conflicts-text">
            Para aceitar, você fecha a agenda nesses horários. Os agendamentos de lá são cancelados, com reembolso de 100% aos clientes. Esse trecho sai da sua disponibilidade de lá nesse dia e não volta sozinho, mesmo que a diária seja desfeita depois.
          </p>
          <ul class="flex flex-col gap-2">
            <li
              v-for="conflict in conflicts.list"
              :key="conflict.barbershopId"
              class="flex flex-col gap-1 rounded-md border border-input bg-card p-3"
            >
              <span class="font-semibold">{{ conflict.barbershopName }}</span>
              <span class="text-sm">
                Agenda fechada: {{ conflict.intervals.map(timeRange).join(', ') }}
              </span>
              <span
                v-if="conflict.appointments.length"
                class="text-sm"
              >
                {{ conflict.appointments.length === 1 ? '1 agendamento cancelado' : `${conflict.appointments.length} agendamentos cancelados` }}:
                {{ conflict.appointments.map(timeRange).join(', ') }}
              </span>
              <span
                v-else
                class="text-sm text-muted-foreground"
              >
                Nenhum agendamento nesse horário.
              </span>
            </li>
          </ul>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="h-11 rounded-md bg-primary px-4 font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
              :disabled="busy"
              @click="acceptInvitation(invitation, { closeConflicts: true })"
            >
              Fechar a agenda e aceitar
            </button>
            <button
              type="button"
              class="h-11 rounded-md border border-input bg-card px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
              :disabled="busy"
              @click="declineInvitation(invitation)"
            >
              Recusar diária
            </button>
            <button
              type="button"
              class="h-11 rounded-md border border-input bg-card px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              @click="conflicts = null"
            >
              Agora não
            </button>
          </div>
        </div>
      </li>
    </ul>
  </section>
  <!-- Fora da seção: se o convite sumir da lista (expirado, já respondido), a mensagem continua. -->
  <p
    v-if="errorMessage"
    role="alert"
    class="rounded-xl border bg-card p-4 text-sm font-semibold text-destructive"
  >
    {{ errorMessage }}
  </p>
  <p
    v-if="doneMessage"
    role="status"
    class="rounded-xl border bg-card p-4 font-semibold"
  >
    {{ doneMessage }}
  </p>
</template>
