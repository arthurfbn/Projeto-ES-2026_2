import { onScopeDispose, ref, watch } from 'vue'
import { asBrazilianState } from '@shavey/contracts'
import { searchStreets, type StreetSuggestion } from './cep-lookup'

const MIN_LETTERS = 3
const PAUSE_MS = 300

type StreetForm = { state: string; city: string; addressLine: string }

/**
 * Sugestões de logradouro do ViaCEP (spec 002, R9): com UF e cidade escolhidas e 3+ letras no
 * logradouro, busca depois de uma pausa na digitação e cancela a busca anterior. Falha ou demora
 * do ViaCEP só esconde as sugestões; o logradouro continua sendo digitado à mão.
 */
export function useStreetSuggestions(form: StreetForm, enabled: () => boolean) {
  const suggestions = ref<StreetSuggestion[]>([])
  let timer: ReturnType<typeof setTimeout> | undefined
  let current: AbortController | null = null
  /** Logradouro que veio de uma sugestão escolhida: não busca de novo por ele. */
  let chosen: string | null = null

  function cancel() {
    clearTimeout(timer)
    current?.abort()
    current = null
  }

  async function search(place: { state: string; city: string; street: string }) {
    const controller = new AbortController()
    current = controller
    try {
      const found = await searchStreets(place, { signal: controller.signal })
      if (current === controller) suggestions.value = found
    } catch {
      if (current === controller) suggestions.value = []
    }
  }

  watch(
    () => [form.state, form.city, form.addressLine] as const,
    ([stateText, cityText, streetText]) => {
      cancel()
      const state = asBrazilianState(stateText)
      const city = cityText.trim()
      const street = streetText.trim()
      if (!enabled() || !state || city === '' || street.length < MIN_LETTERS || streetText === chosen) {
        suggestions.value = []
        return
      }
      // As sugestões anteriores ficam até chegarem as novas, para a lista não piscar a cada tecla.
      timer = setTimeout(() => void search({ state, city, street }), PAUSE_MS)
    },
  )

  onScopeDispose(cancel)

  return {
    suggestions,
    /** Avisa que a pessoa escolheu esta sugestão (o logradouro dela não dispara outra busca). */
    markChosen: (suggestion: StreetSuggestion) => {
      chosen = suggestion.addressLine
      suggestions.value = []
    },
  }
}
