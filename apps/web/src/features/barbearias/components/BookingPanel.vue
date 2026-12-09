<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Appointment, PageService, PaymentMethod, Slot } from '@shavey/contracts'
import TextField from '@/components/TextField.vue'
import { ApiError } from '@/lib/http'
import { formatTime, nextDays, todaySaoPaulo } from '@/lib/dates'
import { formatCents, parseMoneyToCents } from '@/lib/money'
import { goToExternal } from '@/lib/navigation'
import { cancellationNotice } from '../cancellation-notice'
import { useCreateAppointment, useSlots } from '../queries'

/**
 * Agendar um serviço (spec 003, R5–R11, R16): barbeiro ou "qualquer barbeiro" → dia → horário →
 * pagar no local ou online (com gorjeta opcional). O barbeiro atribuído e o preço aparecem antes de
 * confirmar (ADR-0023). Online leva ao Checkout do provedor; quem confirma é o webhook.
 */
const props = defineProps<{ barbershopId: string; service: PageService }>()
const emit = defineEmits<{ close: [] }>()

const ANY = 'any'
const barberChoice = ref<string>(ANY)
const days = nextDays(todaySaoPaulo(), 14)
const date = ref(days[0]?.date ?? todaySaoPaulo())
const selected = ref<Slot | null>(null)
const booked = ref<Appointment | null>(null)

const slotsInput = computed(() => ({
  barbershopId: props.barbershopId,
  serviceId: props.service.id,
  date: date.value,
  ...(barberChoice.value === ANY ? {} : { membershipId: barberChoice.value }),
}))
const { data: slots, isPending, isError, refetch } = useSlots(slotsInput)
const booking = useCreateAppointment(() => props.barbershopId)

watch([barberChoice, date], () => {
  selected.value = null
  booking.reset()
})

const prices = computed(() => props.service.barbers.map((barber) => barber.priceCents))
const fromPrice = computed(() => Math.min(...prices.value))
const pricesDiffer = computed(() => new Set(prices.value).size > 1)
const owesCharges = computed(() => {
  const error = booking.error.value
  return error instanceof ApiError && error.error?.error === 'CLIENT_HAS_OPEN_CHARGES'
})
const bookingError = computed(() => {
  const error = booking.error.value
  if (!error) return null
  return error instanceof ApiError && error.error?.message ? error.error.message : 'Não foi possível agendar. Tente de novo.'
})

const paymentMethod = ref<PaymentMethod>('on_site')
const tip = ref('')
/** Gorjeta digitada em centavos; vazio = 0; texto inválido = NaN (erro no campo). */
const tipCents = computed(() => (tip.value.trim() === '' ? 0 : parseMoneyToCents(tip.value)))
const tipError = computed(() =>
  paymentMethod.value === 'online' && Number.isNaN(tipCents.value) ? 'Informe a gorjeta em reais, ex.: 5,00.' : undefined,
)
const totalCents = computed(() =>
  (selected.value?.barber.priceCents ?? 0) + (paymentMethod.value === 'online' && !tipError.value ? tipCents.value : 0),
)

/** Spec 004, R4: a política aparece antes de confirmar, para o horário e a forma de pagamento escolhidos. */
const policyLines = computed(() =>
  selected.value ? cancellationNotice(selected.value.startsAt, new Date(), paymentMethod.value) : [],
)

async function confirm() {
  if (!selected.value || tipError.value) return
  try {
    const { appointment, checkoutUrl } = await booking.mutateAsync({
      serviceId: props.service.id,
      startsAt: selected.value.startsAt,
      paymentMethod: paymentMethod.value,
      ...(paymentMethod.value === 'online' && tipCents.value > 0 ? { tipCents: tipCents.value } : {}),
      ...(barberChoice.value === ANY ? {} : { membershipId: barberChoice.value }),
    })
    // Online: o horário fica reservado e o pagamento acontece na página do provedor (ADR-0013).
    if (checkoutUrl) {
      goToExternal(checkoutUrl)
      return
    }
    booked.value = appointment
  } catch {
    // Horário tomado por outro cliente: a lista é recarregada e a mensagem aparece.
    selected.value = null
  }
}

const dayLabel = (iso: string) => days.find((day) => day.date === date.value)?.label ?? iso
</script>

<template>
  <section
    class="flex flex-col gap-4 rounded-xl border bg-card p-4"
    :aria-label="`Agendar ${service.name}`"
  >
    <div
      v-if="booked"
      class="flex flex-col gap-3"
      role="status"
    >
      <p class="font-display text-xl font-extrabold">
        Horário marcado.
      </p>
      <p>
        {{ service.name }} com {{ booked.barber.name }}, {{ dayLabel(booked.startsAt) }} às
        {{ formatTime(booked.startsAt) }}. {{ formatCents(booked.priceCents) }}, pagamento no local.
      </p>
      <button
        type="button"
        class="h-11 self-start rounded-md border px-4 font-semibold"
        @click="emit('close')"
      >
        Fechar
      </button>
    </div>

    <template v-else>
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-2 font-semibold">
          Com quem
        </legend>
        <label class="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
          <span class="flex items-center gap-2">
            <input
              v-model="barberChoice"
              type="radio"
              :value="ANY"
            >
            Qualquer barbeiro
          </span>
          <span class="text-sm text-muted-foreground tabular-nums">
            {{ pricesDiffer ? `a partir de ${formatCents(fromPrice)}` : formatCents(fromPrice) }}
          </span>
        </label>
        <label
          v-for="barber in service.barbers"
          :key="barber.membershipId"
          class="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
        >
          <span class="flex items-center gap-2">
            <input
              v-model="barberChoice"
              type="radio"
              :value="barber.membershipId"
            >
            {{ barber.name }}
          </span>
          <span class="text-sm text-muted-foreground tabular-nums">{{ formatCents(barber.priceCents) }}</span>
        </label>
      </fieldset>

      <div class="flex flex-col gap-2">
        <span class="font-semibold">Dia</span>
        <ul
          class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
          aria-label="Dias"
        >
          <li
            v-for="day in days"
            :key="day.date"
            class="shrink-0"
          >
            <button
              type="button"
              :aria-pressed="date === day.date"
              class="h-10 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              :class="date === day.date ? 'border-accent bg-accent text-accent-foreground' : 'bg-card'"
              @click="date = day.date"
            >
              {{ day.label }}
            </button>
          </li>
        </ul>
      </div>

      <div
        class="flex flex-col gap-2"
        aria-live="polite"
      >
        <span class="font-semibold">Horário</span>
        <div
          v-if="isPending"
          class="h-16 animate-pulse rounded-md bg-muted"
          aria-label="Carregando horários"
        />
        <div
          v-else-if="isError"
          class="flex flex-col gap-2"
        >
          <p>Não foi possível carregar os horários.</p>
          <button
            type="button"
            class="h-11 self-start rounded-md border px-4 font-semibold"
            @click="refetch()"
          >
            Tentar de novo
          </button>
        </div>
        <p
          v-else-if="!slots?.slots.length"
          class="text-muted-foreground"
        >
          Sem horário livre neste dia. Tente outro.
        </p>
        <ul
          v-else
          class="grid grid-cols-4 gap-2"
          aria-label="Horários livres"
        >
          <li
            v-for="slot in slots.slots"
            :key="slot.startsAt"
          >
            <button
              type="button"
              :aria-pressed="selected?.startsAt === slot.startsAt"
              class="h-10 w-full rounded-md border text-sm font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              :class="selected?.startsAt === slot.startsAt ? 'border-accent bg-accent text-accent-foreground' : 'bg-card'"
              @click="selected = slot"
            >
              {{ formatTime(slot.startsAt) }}
            </button>
          </li>
        </ul>
      </div>

      <p
        v-if="bookingError"
        class="text-destructive"
        role="alert"
      >
        {{ bookingError }}
        <!-- Spec 004, R8: com cobrança em aberto, o caminho é quitar no Início. -->
        <RouterLink
          v-if="owesCharges"
          :to="{ name: 'home' }"
          class="font-semibold underline underline-offset-4"
        >Ir ao Início</RouterLink>
      </p>

      <div
        v-if="selected"
        class="flex flex-col gap-3 border-t pt-4"
      >
        <p data-testid="booking-summary">
          {{ service.name }} com <strong>{{ selected.barber.name }}</strong>, {{ dayLabel(selected.startsAt) }} às
          {{ formatTime(selected.startsAt) }} · {{ formatCents(selected.barber.priceCents) }} ·
          {{ selected.barber.durationMinutes }} min
        </p>
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-2 font-semibold">
            Pagamento
          </legend>
          <div class="grid grid-cols-2 gap-2">
            <label
              v-for="option in [{ value: 'on_site', label: 'No local' }, { value: 'online', label: 'Online agora' }]"
              :key="option.value"
              class="flex h-11 cursor-pointer items-center justify-center rounded-md border border-input px-2 text-sm font-semibold has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
            >
              <input
                v-model="paymentMethod"
                type="radio"
                name="payment-method"
                :value="option.value"
                class="sr-only"
              >
              {{ option.label }}
            </label>
          </div>
          <p class="text-sm text-muted-foreground">
            {{
              paymentMethod === 'online'
                ? 'Você paga com cartão numa página segura de pagamento (modo de teste). O horário fica reservado por 30 minutos.'
                : 'Pagamento no local, na barbearia.'
            }}
          </p>
        </fieldset>
        <TextField
          v-if="paymentMethod === 'online'"
          v-model="tip"
          label="Gorjeta (opcional, R$)"
          inputmode="decimal"
          placeholder="0,00"
          hint="Vai inteira para o barbeiro."
          :error="tipError"
        />
        <p
          class="font-semibold tabular-nums"
          data-testid="booking-total"
        >
          Total: {{ formatCents(totalCents) }}
        </p>
        <section
          class="flex flex-col gap-1 rounded-md border bg-muted p-3 text-sm"
          aria-labelledby="cancellation-policy-title"
          data-testid="cancellation-policy"
        >
          <h4
            id="cancellation-policy-title"
            class="font-semibold"
          >
            Se precisar cancelar
          </h4>
          <p
            v-for="line in policyLines"
            :key="line"
          >
            {{ line }}
          </p>
        </section>
        <button
          type="button"
          class="flex h-13 items-center justify-center rounded-md bg-primary px-4 font-display text-lg font-extrabold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
          :disabled="booking.isPending.value || Boolean(tipError)"
          @click="confirm"
        >
          {{ paymentMethod === 'online' ? 'Ir para o pagamento' : 'Confirmar agendamento' }}
        </button>
      </div>
    </template>
  </section>
</template>
