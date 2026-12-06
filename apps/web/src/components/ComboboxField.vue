<script setup lang="ts" generic="T">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { normalizePlaceName } from '@shavey/contracts'

/**
 * Campo de texto com lista de opções (padrão combobox da WAI-ARIA): digitar filtra, setas
 * percorrem, Enter escolhe, Esc fecha. O valor é o texto do campo; escolher uma opção troca o
 * texto pelo valor dela. Usado em UF e cidade (spec 002, R4, R5).
 */
const props = defineProps<{
  label: string
  options: readonly T[]
  /** Texto da opção na lista. Padrão: a própria opção. */
  optionLabel?: (option: T) => string
  /** Texto que vai para o campo ao escolher. Padrão: o texto da opção. */
  optionValue?: (option: T) => string
  /** A lista já chega filtrada pelo texto (ex.: sugestões buscadas fora): mostra como veio. */
  prefiltered?: boolean
  /** Ao sair, troca o texto pela opção igual a ele, sem olhar maiúsculas e acentos ("sao paulo" → "São Paulo"). */
  matchOnBlur?: boolean
  /** Aviso na lista quando nada bate com o texto. Sem ele, a lista só some. */
  emptyText?: string
  autocomplete?: string
  placeholder?: string
  error?: string
  hint?: string
  /** Preenchido pelo sistema (ex.: pelo CEP): visível e focável, sem lista e sem edição. */
  readonly?: boolean
}>()

const emit = defineEmits<{ blur: []; select: [option: T] }>()
defineSlots<{ option?: (props: { option: T }) => unknown }>()
const model = defineModel<string>({ required: true })

/** Lista longa (cidades de MG passam de 800) só mostra o começo; digitar estreita. */
const MAX_VISIBLE = 50

const id = useId()
const listboxId = `${id}-lista`
const optionId = (index: number) => `${id}-opcao-${index}`
const messageId = computed(() => (props.error || props.hint ? `${id}-msg` : undefined))

const open = ref(false)
const activeIndex = ref(-1)

const labelOf = (option: T) => props.optionLabel?.(option) ?? String(option)
const valueOf = (option: T) => props.optionValue?.(option) ?? labelOf(option)

const indexed = computed(() => props.options.map((option) => ({ option, key: normalizePlaceName(labelOf(option)) })))

/** Opções que batem com o texto: as que começam com ele primeiro, depois as que o contêm. */
const matches = computed(() => {
  const query = normalizePlaceName(model.value)
  if (props.prefiltered || query === '') return indexed.value.map((entry) => entry.option)
  const starting = indexed.value.filter((entry) => entry.key.startsWith(query))
  const containing = indexed.value.filter((entry) => !entry.key.startsWith(query) && entry.key.includes(query))
  return [...starting, ...containing].map((entry) => entry.option)
})
const visible = computed(() => matches.value.slice(0, MAX_VISIBLE))

const listMessage = computed(() => {
  if (visible.value.length === 0) return props.emptyText
  if (matches.value.length > MAX_VISIBLE) return 'Continue digitando para ver as outras opções.'
  return undefined
})
const expanded = computed(() => open.value && !props.readonly && (visible.value.length > 0 || !!listMessage.value))

watch(visible, () => (activeIndex.value = -1))
watch(activeIndex, async (index) => {
  if (index < 0) return
  await nextTick()
  document.getElementById(optionId(index))?.scrollIntoView?.({ block: 'nearest' })
})

function show() {
  if (!props.readonly) open.value = true
}

function close() {
  open.value = false
  activeIndex.value = -1
}

function choose(option: T) {
  model.value = valueOf(option)
  close()
  emit('select', option)
}

function onInput(event: Event) {
  model.value = (event.target as HTMLInputElement).value
  show()
}

function onKeydown(event: KeyboardEvent) {
  if (props.readonly) return
  const last = visible.value.length - 1
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    if (!open.value) return show()
    activeIndex.value = activeIndex.value >= last ? 0 : activeIndex.value + 1
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    if (!open.value) return show()
    activeIndex.value = activeIndex.value <= 0 ? last : activeIndex.value - 1
  } else if (event.key === 'Enter' && expanded.value && activeIndex.value >= 0) {
    event.preventDefault()
    const option = visible.value[activeIndex.value]
    if (option !== undefined) choose(option)
  } else if (event.key === 'Escape' && expanded.value) {
    event.preventDefault()
    close()
  }
}

function onBlur() {
  close()
  if (props.matchOnBlur && !props.readonly) {
    const typed = normalizePlaceName(model.value)
    const same = indexed.value.find((entry) => entry.key === typed)
    if (same && valueOf(same.option) !== model.value) model.value = valueOf(same.option)
  }
  emit('blur')
}
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <label
      :for="id"
      class="text-sm font-semibold"
    >{{ label }}</label>
    <div class="relative">
      <input
        :id="id"
        :value="model"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="expanded ? 'true' : 'false'"
        :aria-controls="listboxId"
        :aria-activedescendant="expanded && activeIndex >= 0 ? optionId(activeIndex) : undefined"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="messageId"
        :autocomplete="autocomplete"
        :placeholder="placeholder"
        :readonly="readonly"
        class="h-12 w-full rounded-md border bg-card pl-3 pr-10 text-foreground placeholder:text-muted-foreground/70 read-only:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        :class="error ? 'border-destructive' : 'border-input'"
        @input="onInput"
        @keydown="onKeydown"
        @focus="show"
        @click="show"
        @blur="onBlur"
      >
      <span
        v-if="!readonly && !prefiltered"
        class="pointer-events-none absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          class="size-4"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </span>
      <div
        v-show="expanded"
        class="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-input bg-popover text-popover-foreground shadow-lg"
      >
        <ul
          :id="listboxId"
          role="listbox"
          :aria-label="label"
          class="max-h-64 overflow-y-auto"
          :class="visible.length > 0 ? 'py-1' : ''"
        >
          <li
            v-for="(option, index) in visible"
            :id="optionId(index)"
            :key="`${index}-${labelOf(option)}`"
            role="option"
            :aria-selected="index === activeIndex ? 'true' : 'false'"
            class="cursor-pointer px-3 py-3 leading-tight"
            :class="index === activeIndex ? 'bg-muted' : 'hover:bg-muted/60'"
            @mousedown.prevent
            @click="choose(option)"
          >
            <slot
              name="option"
              :option="option"
            >
              {{ labelOf(option) }}
            </slot>
          </li>
        </ul>
        <p
          v-if="listMessage"
          class="px-3 py-2 text-sm text-muted-foreground"
          :class="visible.length > 0 ? 'border-t border-input' : ''"
        >
          {{ listMessage }}
        </p>
      </div>
    </div>
    <p
      v-if="error"
      :id="messageId"
      class="text-sm text-destructive"
    >
      {{ error }}
    </p>
    <p
      v-else-if="hint"
      :id="messageId"
      class="text-sm text-muted-foreground"
    >
      {{ hint }}
    </p>
  </div>
</template>
