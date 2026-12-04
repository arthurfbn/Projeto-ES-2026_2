import { todaySaoPaulo } from '@/lib/dates'

/** Período padrão dos painéis: o mês atual em São Paulo, do dia 1 ao último dia (fim inclusivo). */
export function currentMonth(today: string = todaySaoPaulo()): { from: string; to: string } {
  const month = today.slice(0, 7)
  const [year = 0, monthNumber = 1] = month.split('-').map(Number)
  return { from: `${month}-01`, to: new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10) }
}

export const inputClass =
  'h-11 w-full rounded-md border border-input bg-card px-3 text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring'
