import { computed, ref, watch } from 'vue'
import { lookupCep, type CepAddress } from './cep-lookup'

export type AddressField = keyof CepAddress
type AddressForm = { cep: string } & CepAddress

const ADDRESS_FIELDS: readonly AddressField[] = ['addressLine', 'neighborhood', 'city', 'state']

export type CepLookupStatus = 'idle' | 'loading' | 'found' | 'not_found' | 'failed'

/**
 * Preenche logradouro, bairro, cidade e UF pelo CEP (#21). Busca só quando o CEP chega a 8 dígitos
 * e cancela a busca anterior. Trava apenas os campos que vieram preenchidos; o que veio vazio
 * fica aberto. Trocar o CEP limpa e destrava o que foi preenchido automaticamente, sem tocar no
 * que a pessoa digitou. Falha do ViaCEP nunca trava o formulário: tudo fica aberto.
 * CEP inexistente limpa o próprio CEP, para o formulário não seguir com ele (spec 002, R6).
 */
export function useCepAutofill(form: AddressForm, onFilled?: (fields: AddressField[]) => void) {
  const status = ref<CepLookupStatus>('idle')
  /** O que veio do ViaCEP, campo a campo. */
  const filled = ref<Partial<Record<AddressField, string>>>({})
  /** Preenchidos que a tela reabriu para correção (ex.: cidade fora da lista do IBGE, R7). */
  const unlocked = ref<AddressField[]>([])
  let current: AbortController | null = null
  let clearingRejectedCep = false

  function clearFilled() {
    for (const field of ADDRESS_FIELDS) {
      if (field in filled.value && form[field] === filled.value[field]) form[field] = ''
    }
    filled.value = {}
    unlocked.value = []
  }

  async function search(cep: string) {
    const controller = new AbortController()
    current = controller
    status.value = 'loading'
    try {
      const result = await lookupCep(cep, { signal: controller.signal })
      if (current !== controller) return
      if (result.kind === 'not_found') {
        clearingRejectedCep = true
        form.cep = ''
        status.value = 'not_found'
        return
      }
      const fields = ADDRESS_FIELDS.filter((field) => result.address[field] !== '')
      const values: Partial<Record<AddressField, string>> = {}
      for (const field of fields) values[field] = form[field] = result.address[field]
      filled.value = values
      status.value = 'found'
      onFilled?.(fields)
    } catch {
      // Busca trocada por outra (novo CEP) não é falha; o resto (rede, tempo, formato) é.
      if (current === controller) status.value = 'failed'
    }
  }

  const digits = computed(() => form.cep.replace(/\D/g, ''))

  watch(digits, (cep) => {
    current?.abort()
    current = null
    clearFilled()
    // O CEP apagado por não existir mantém o aviso até a pessoa digitar outro.
    if (clearingRejectedCep) {
      clearingRejectedCep = false
      return
    }
    status.value = 'idle'
    if (cep.length === 8) void search(cep)
  })

  return {
    status,
    loading: computed(() => status.value === 'loading'),
    isLocked: (field: AddressField) => field in filled.value && !unlocked.value.includes(field),
    /** Reabre um campo preenchido pelo CEP para a pessoa corrigir; ele ainda sai ao trocar o CEP. */
    unlock: (field: AddressField) => {
      if (!unlocked.value.includes(field)) unlocked.value = [...unlocked.value, field]
    },
  }
}
