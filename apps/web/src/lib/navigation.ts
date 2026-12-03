/** Sai do app para uma página externa (ex.: o Checkout do provedor de pagamento). Isolado para os testes. */
export function goToExternal(url: string): void {
  window.location.assign(url)
}
