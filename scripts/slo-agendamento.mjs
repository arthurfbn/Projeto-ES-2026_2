// SLO de criação de agendamento (ADR-0010): mede POST /barbershops/:id/appointments com o serviço aquecido.
// Uso: node scripts/slo-agendamento.mjs [total=200] [concorrência=1]
// Cria contas @slo.test, uma barbearia e agendamentos: rode contra o banco local descartável.
// Outro ambiente só com SLO_BASE_URL e a dupla de acordo (docs/metricas.md).
import { randomBytes } from 'node:crypto'

const base = process.env.SLO_BASE_URL ?? 'http://localhost:5173/api'
const origin = new URL(base).origin
const total = Number(process.argv[2] ?? 200)
const concurrency = Number(process.argv[3] ?? 1)
const warmUp = 10
const password = `slo-${randomBytes(8).toString('hex')}`
const tag = randomBytes(3).toString('hex')

async function call(cookie, method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', origin, ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`)
  return { json: text ? JSON.parse(text) : null, cookie: res.headers.get('set-cookie')?.split(';')[0] }
}

async function signUp(name) {
  const email = `${name.toLowerCase().replace(/\W/g, '')}.${tag}@slo.test`
  for (;;) {
    try {
      return (await call(null, 'POST', '/auth/signup', { name, email, phone: '11987654321', password })).cookie
    } catch (error) {
      if (!String(error).includes('→ 429')) throw error
      await new Promise((resolve) => setTimeout(resolve, 61_000)) // limite de cadastros por minuto
    }
  }
}

const dayMs = 86_400_000
const saoPauloDate = (offsetDays) => new Date(Date.now() - 3 * 3_600_000 + offsetDays * dayMs).toISOString().slice(0, 10)

// Gerente que também é barbeiro, serviço de 15 min e disponibilidade das 08:00 às 20:00 todos os dias.
const manager = await signUp('Gerente SLO')
const barbershop = await call(manager, 'POST', '/barbershops', {
  name: `SLO ${tag}`, cep: '01310100', street: 'Avenida Paulista', number: '1578',
  neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP', alsoBarber: true,
})
const shopId = barbershop.json.barbershop.id
const serviceId = (await call(manager, 'POST', `/barbershops/${shopId}/services`, { name: 'Corte', priceCents: 5000, durationMinutes: 15 })).json.service.id
const membershipId = (await call(manager, 'GET', `/barbershops/${shopId}/memberships`)).json.memberships[0].id
await call(manager, 'PUT', `/barbershops/${shopId}/memberships/${membershipId}/services/${serviceId}`, {})
for (const weekday of [0, 1, 2, 3, 4, 5, 6]) {
  await call(manager, 'POST', `/memberships/${membershipId}/availability`, { weekday, startMinute: 480, endMinute: 1200, validFrom: saoPauloDate(0) })
}

// 48 horários por dia a partir de amanhã, no fuso de São Paulo (-03:00).
const slots = []
for (let day = 1; slots.length < total + warmUp; day++) {
  for (let minute = 480; minute < 1200 && slots.length < total + warmUp; minute += 15) {
    const hh = String(Math.floor(minute / 60)).padStart(2, '0')
    const mm = String(minute % 60).padStart(2, '0')
    slots.push(`${saoPauloDate(day)}T${hh}:${mm}:00-03:00`)
  }
}

const clients = []
for (let i = 0; i < Math.ceil((total + warmUp) / 75); i++) clients.push(await signUp(`Cliente SLO ${i}`))

async function book(i) {
  const started = performance.now()
  await call(clients[i % clients.length], 'POST', `/barbershops/${shopId}/appointments`, {
    serviceId, membershipId, startsAt: slots[i], paymentMethod: 'on_site',
  })
  return performance.now() - started
}

for (let i = 0; i < warmUp; i++) await book(i)
const times = []
let next = warmUp
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (next < total + warmUp) times.push(await book(next++))
}))

times.sort((a, b) => a - b)
const percentile = (p) => times[Math.min(times.length - 1, Math.ceil((p / 100) * times.length) - 1)]
const ms = (value) => Number(value.toFixed(1))
console.log(JSON.stringify({
  total: times.length,
  concurrency,
  p50: ms(percentile(50)),
  p95: ms(percentile(95)),
  p99: ms(percentile(99)),
  max: ms(times.at(-1)),
  under500ms: `${((times.filter((t) => t < 500).length / times.length) * 100).toFixed(1)}%`,
}))
