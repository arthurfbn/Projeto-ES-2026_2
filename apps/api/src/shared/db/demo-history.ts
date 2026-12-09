import { randomUUID } from 'node:crypto'
import type { Prisma } from '../../generated/prisma/client'
import { DEMO_EMAIL_DOMAIN, DEMO_START } from './demo-seed'
import type { Db } from './prisma'

/**
 * Histórico da demo (spec 004, R24; #74): semanas de atendimento desde o início da demo até ontem,
 * para que os painéis, a Agenda ("Anteriores") e as avaliações tenham números na apresentação. Os
 * dados imitam o que o sistema grava pelos casos de uso:
 * - concluído: pagamento no local registrado pelo barbeiro (às vezes com gorjeta), lançamento de
 *   comissão pela regra "Padrão 40%" e, em parte deles, uma avaliação;
 * - cancelado pelo cliente com antecedência (100%, sem cobrança);
 * - cancelado tarde ou não comparecimento: cobrança em aberto, quitada no local dias depois, exceto
 *   a do não comparecimento mais recente na Navalha, que fica aberta para `cliente05` (passo "d" do roteiro).
 * Também deixa atendimentos de hoje para concluir ao vivo, quando o barbeiro atende no dia.
 *
 * Determinístico (sorteio com semente fixa) e relativo a `now`. Roda uma vez por banco: o primeiro
 * agendamento do histórico tem um id fixo que serve de marcador.
 */

export const HISTORY_MARKER_ID = 'de300000-0000-4000-8000-000000000074'
export const OPEN_CHARGE_CLIENT = 'cliente05'
/** A cobrança aberta é da Navalha: no roteiro, o cliente tenta agendar na Capital e não consegue (R8). */
export const OPEN_CHARGE_SHOP = 'Barbearia Navalha'
const TODAY_CLIENTS = ['cliente02', 'cliente03', 'cliente04']
/** Horários de hoje para concluir ao vivo (minutos do dia em São Paulo), se couberem na disponibilidade. */
const TODAY_STARTS = [15 * 60, 16 * 60, 17 * 60, 18 * 60]
const TODAY_BARBERS = ['carlos.melo', 'joao.souza']
export const LATE_CANCEL_CLIENT = 'cliente06'
const LATE_CANCEL_START = 11 * 60

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const SAO_PAULO_OFFSET = '-03:00'

const comments = [
  'Corte impecável, saí renovado.',
  'Pontual e caprichoso. Volto com certeza.',
  'Atendimento muito bom, ambiente tranquilo.',
  'Ficou exatamente como pedi.',
  'Demorou um pouco, mas o resultado compensou.',
  null,
  null,
]
const ratings = [5, 5, 5, 4, 4, 4, 3]
const onSiteMethods = ['pix', 'card', 'cash'] as const

/** Sorteio determinístico (mulberry32): o mesmo histórico em qualquer banco. */
function random(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const saoPauloDay = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(at)
const atMinute = (day: string, minute: number) =>
  new Date(`${day}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00${SAO_PAULO_OFFSET}`)
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay()
const nextDay = (day: string) => new Date(new Date(`${day}T12:00:00Z`).getTime() + DAY).toISOString().slice(0, 10)

type Membership = {
  id: string
  barbershopId: string
  userId: string
  managerIds: string[]
  barbershopName: string
  barberName: string
  services: { id: string; name: string; priceCents: number; durationMinutes: number }[]
  windows: { weekday: number; startMinute: number; endMinute: number }[]
  commission: { ruleId: string; activationId: string; percentageBp: number } | null
}

async function loadMemberships(db: Db): Promise<Membership[]> {
  const rows = await db.barberMembership.findMany({
    where: {
      kind: 'fixed',
      isActive: true,
      barbershop: { managers: { some: { user: { email: { endsWith: `@${DEMO_EMAIL_DOMAIN}` } } } } },
    },
    orderBy: [{ barbershop: { name: 'asc' } }, { user: { email: 'asc' } }],
    select: {
      id: true,
      barbershopId: true,
      userId: true,
      user: { select: { name: true } },
      barbershop: { select: { name: true, managers: { select: { userId: true } } } },
      barberServices: {
        where: { service: { isActive: true } },
        orderBy: { service: { name: 'asc' } },
        select: {
          priceCents: true,
          durationMinutes: true,
          service: { select: { id: true, name: true, priceCents: true, durationMinutes: true } },
        },
      },
      availabilities: { where: { validUntil: null }, select: { weekday: true, startMinute: true, endMinute: true } },
      commissionActivations: {
        where: { rule: { kind: 'percentage', name: 'Padrão 40%' } },
        orderBy: { startsOn: 'asc' },
        take: 1,
        select: { id: true, ruleId: true, rule: { select: { percentageBp: true } } },
      },
    },
  })
  return rows.map((row) => {
    const activation = row.commissionActivations[0]
    return {
      id: row.id,
      barbershopId: row.barbershopId,
      userId: row.userId,
      managerIds: row.barbershop.managers.map((manager) => manager.userId),
      barbershopName: row.barbershop.name,
      barberName: row.user.name,
      services: row.barberServices.map((own) => ({
        id: own.service.id,
        name: own.service.name,
        priceCents: own.priceCents ?? own.service.priceCents,
        durationMinutes: own.durationMinutes ?? own.service.durationMinutes,
      })),
      windows: row.availabilities,
      commission:
        activation && activation.rule.percentageBp !== null
          ? { ruleId: activation.ruleId, activationId: activation.id, percentageBp: activation.rule.percentageBp }
          : null,
    }
  })
}

const whenLabel = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

export async function seedDemoHistory(db: Db, now: Date): Promise<boolean> {
  if (await db.appointment.findUnique({ where: { id: HISTORY_MARKER_ID }, select: { id: true } })) return false

  const memberships = (await loadMemberships(db)).filter((m) => m.commission && m.services.length > 0)
  const clientRows = await db.user.findMany({
    where: { email: { startsWith: 'cliente', endsWith: `@${DEMO_EMAIL_DOMAIN}` } },
    orderBy: { email: 'asc' },
    select: { id: true, name: true, email: true },
  })
  const clientId = (login: string) => clientRows.find((c) => c.email === `${login}@${DEMO_EMAIL_DOMAIN}`)?.id
  const openChargeClientId = clientId(OPEN_CHARGE_CLIENT)
  // O cliente da demo ao vivo (cliente01) e o da cobrança aberta não entram no sorteio de faltas.
  const historyClients = clientRows.filter((c) => !c.email.startsWith('cliente01@'))
  if (memberships.length === 0 || historyClients.length === 0 || !openChargeClientId) return false

  const next = random(74)
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T

  const appointments: Prisma.AppointmentCreateManyInput[] = []
  const payments: Prisma.PaymentCreateManyInput[] = []
  const entries: Prisma.CommissionEntryCreateManyInput[] = []
  const reviews: Prisma.ReviewCreateManyInput[] = []
  const charges: Prisma.OutstandingChargeCreateManyInput[] = []
  const notices: Prisma.NoticeCreateManyInput[] = []
  let lastNoShow: { appointmentIndex: number; chargeIndex: number; paymentIndex: number } | null = null

  const today = saoPauloDay(now)
  for (let day = DEMO_START; day < today; day = nextDay(day)) {
    const weekday = weekdayOf(day)
    for (const membership of memberships) {
      for (const window of membership.windows.filter((w) => w.weekday === weekday)) {
        let minute = window.startMinute
        while (minute < window.endMinute) {
          const service = pick(membership.services)
          if (minute + service.durationMinutes > window.endMinute || next() > 0.5) {
            minute += 30
            continue
          }
          const startsAt = atMinute(day, minute)
          const endsAt = new Date(startsAt.getTime() + service.durationMinutes * MINUTE)
          minute += service.durationMinutes
          const client = pick(historyClients)
          const id = appointments.length === 0 ? HISTORY_MARKER_ID : randomUUID()
          const createdAt = new Date(startsAt.getTime() - (1 + Math.floor(next() * 5)) * DAY)
          const base = {
            id,
            barbershopId: membership.barbershopId,
            clientUserId: client.id,
            barberUserId: membership.userId,
            membershipId: membership.id,
            serviceId: service.id,
            startsAt,
            endsAt,
            priceCents: service.priceCents,
            durationMinutes: service.durationMinutes,
            paymentMethod: 'on_site' as const,
            createdAt,
          }
          const outcome = next()

          if (outcome < 0.84) {
            appointments.push({ ...base, status: 'completed' })
            const tipCents = next() < 0.3 ? pick([500, 1000]) : 0
            payments.push({
              barbershopId: membership.barbershopId,
              appointmentId: id,
              provider: 'manual',
              onSiteMethod: pick(onSiteMethods),
              amountCents: service.priceCents,
              tipCents,
              status: 'paid',
              paidAt: endsAt,
              recordedByUserId: membership.userId,
              createdAt: endsAt,
            })
            const commission = membership.commission
            if (commission) {
              entries.push({
                barbershopId: membership.barbershopId,
                appointmentId: id,
                membershipId: membership.id,
                serviceId: service.id,
                attendedOn: new Date(`${day}T00:00:00Z`),
                baseCents: service.priceCents,
                // Mesmo arredondamento do core (percentual em pontos-base); os preços da demo dão valor exato.
                commissionCents: Math.round((service.priceCents * commission.percentageBp) / 10_000),
                ruleId: commission.ruleId,
                activationId: commission.activationId,
                createdAt: endsAt,
              })
            }
            if (next() < 0.55) {
              reviews.push({
                barbershopId: membership.barbershopId,
                appointmentId: id,
                clientUserId: client.id,
                rating: pick(ratings),
                comment: pick(comments),
                createdAt: new Date(endsAt.getTime() + 2 * HOUR),
              })
            }
          } else if (outcome < 0.92) {
            appointments.push({
              ...base,
              status: 'cancelled',
              cancelledAt: new Date(startsAt.getTime() - 30 * HOUR),
              cancelledByUserId: client.id,
              cancelledBy: 'client',
              refundablePercentage: 100,
              createdAt: new Date(startsAt.getTime() - 4 * DAY),
            })
          } else {
            const late = outcome < 0.96
            // Cancelado 8h antes de um agendamento feito com 3 dias: faixa de 50% (R2).
            const retainedCents = late ? service.priceCents / 2 : service.priceCents
            const settledAt = new Date(startsAt.getTime() + 2 * DAY)
            appointments.push(
              late
                ? {
                    ...base,
                    status: 'cancelled',
                    cancelledAt: new Date(startsAt.getTime() - 8 * HOUR),
                    cancelledByUserId: client.id,
                    cancelledBy: 'client',
                    refundablePercentage: 50,
                    createdAt: new Date(startsAt.getTime() - 3 * DAY),
                  }
                : { ...base, status: 'no_show' },
            )
            const chargeId = randomUUID()
            charges.push({
              id: chargeId,
              barbershopId: membership.barbershopId,
              appointmentId: id,
              clientUserId: client.id,
              amountCents: retainedCents,
              reason: late ? 'late_cancellation' : 'no_show',
              status: 'settled',
              settledAt,
              createdAt: late ? new Date(startsAt.getTime() - 8 * HOUR) : endsAt,
            })
            payments.push({
              barbershopId: membership.barbershopId,
              appointmentId: id,
              provider: 'manual',
              onSiteMethod: 'pix',
              amountCents: retainedCents,
              status: 'paid',
              paidAt: settledAt,
              recordedByUserId: membership.userId,
              outstandingChargeId: chargeId,
              createdAt: settledAt,
            })
            if (!late && membership.barbershopName === OPEN_CHARGE_SHOP) lastNoShow = { appointmentIndex: appointments.length - 1, chargeIndex: charges.length - 1, paymentIndex: payments.length - 1 }
            if (late && now.getTime() - startsAt.getTime() < 3 * DAY) {
              for (const managerId of membership.managerIds) {
                notices.push({
                  userId: managerId,
                  kind: 'appointment_cancelled',
                  message: `Cancelado pelo cliente: ${service.name} de ${client.name} com ${membership.barberName} na ${membership.barbershopName}, ${whenLabel.format(startsAt)}.`,
                  barbershopId: membership.barbershopId,
                  appointmentId: id,
                  createdAt: new Date(startsAt.getTime() - 8 * HOUR),
                })
              }
            }
          }
        }
      }
    }
  }

  // A falta mais recente na Navalha fica com a cobrança aberta, no nome de cliente05 (R8: não agenda em lugar nenhum).
  if (lastNoShow) {
    const appointment = appointments[lastNoShow.appointmentIndex]
    const charge = charges[lastNoShow.chargeIndex]
    if (appointment && charge) {
      appointment.clientUserId = openChargeClientId
      charge.clientUserId = openChargeClientId
      charge.status = 'open'
      charge.settledAt = null
      payments.splice(lastNoShow.paymentIndex, 1)
    }
  }

  await db.$transaction([
    db.appointment.createMany({ data: appointments }),
    db.outstandingCharge.createMany({ data: charges }),
    db.payment.createMany({ data: payments }),
    db.commissionEntry.createMany({ data: entries }),
    db.review.createMany({ data: reviews }),
    db.notice.createMany({ data: notices }),
  ])

  await seedToday(db, memberships, now, TODAY_CLIENTS.map(clientId))
  await seedLateCancellation(db, memberships, now, clientId(LATE_CANCEL_CLIENT))
  return true
}

/**
 * Cancelamento tardio ao vivo (passo "d" do roteiro): um agendamento novo nunca cai nas faixas de
 * 75/50/25% (R2 exige ter sido feito com 24h ou mais), então a seed deixa um de `cliente06`, feito
 * há 3 dias, com o João na Navalha às 11:00 do próximo dia em que ele atende. Cancelado na véspera
 * entre 11:00 e 23:00, o cliente recupera 75% e fica uma cobrança em aberto de 25%.
 */
async function seedLateCancellation(db: Db, memberships: Membership[], now: Date, clientUserId: string | undefined) {
  const joao = await db.user.findUnique({ where: { email: `joao.souza@${DEMO_EMAIL_DOMAIN}` }, select: { id: true } })
  const membership = memberships.find((m) => m.userId === joao?.id && m.barbershopName === OPEN_CHARGE_SHOP)
  const service = membership?.services.find((s) => s.name === 'Corte')
  if (!membership || !service || !clientUserId) return

  let day = nextDay(saoPauloDay(now))
  for (let tries = 0; tries < 7; tries += 1, day = nextDay(day)) {
    const fits = membership.windows.some(
      (w) => w.weekday === weekdayOf(day) && LATE_CANCEL_START >= w.startMinute && LATE_CANCEL_START + service.durationMinutes <= w.endMinute,
    )
    if (fits) break
  }
  const startsAt = atMinute(day, LATE_CANCEL_START)
  try {
    await db.appointment.create({
      data: {
        barbershopId: membership.barbershopId,
        clientUserId,
        barberUserId: membership.userId,
        membershipId: membership.id,
        serviceId: service.id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + service.durationMinutes * MINUTE),
        priceCents: service.priceCents,
        durationMinutes: service.durationMinutes,
        paymentMethod: 'on_site',
        status: 'confirmed',
        createdAt: new Date(now.getTime() - 3 * DAY),
      },
    })
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('appointments_no_overlap')) throw error
  }
}

/**
 * Atendimentos de hoje para concluir ao vivo (passo "c" do roteiro), dentro da disponibilidade do
 * barbeiro. Um por vez: se o horário já estiver ocupado (constraint de sobreposição), pula.
 */
async function seedToday(db: Db, memberships: Membership[], now: Date, clientIds: (string | undefined)[]) {
  const today = saoPauloDay(now)
  const weekday = weekdayOf(today)
  const barbers = await db.user.findMany({
    where: { email: { in: TODAY_BARBERS.map((login) => `${login}@${DEMO_EMAIL_DOMAIN}`) } },
    select: { id: true },
  })
  let client = 0
  for (const membership of memberships.filter((m) => barbers.some((b) => b.id === m.userId))) {
    const service =
      membership.services.find((s) => s.name.toLowerCase() === 'corte' && s.durationMinutes <= 60) ?? membership.services[0]
    if (!service) continue
    for (const minute of TODAY_STARTS) {
      const fits = membership.windows.some(
        (w) => w.weekday === weekday && minute >= w.startMinute && minute + service.durationMinutes <= w.endMinute,
      )
      const clientUserId = clientIds[client % clientIds.length]
      if (!fits || !clientUserId) continue
      const startsAt = atMinute(today, minute)
      try {
        await db.appointment.create({
          data: {
            barbershopId: membership.barbershopId,
            clientUserId,
            barberUserId: membership.userId,
            membershipId: membership.id,
            serviceId: service.id,
            startsAt,
            endsAt: new Date(startsAt.getTime() + service.durationMinutes * MINUTE),
            priceCents: service.priceCents,
            durationMinutes: service.durationMinutes,
            paymentMethod: 'on_site',
            status: 'confirmed',
            createdAt: new Date(now.getTime() - 2 * DAY),
          },
        })
        client += 1
      } catch (error) {
        // O barbeiro já tem um agendamento nesse horário (alguém agendou de verdade): pula.
        if (!(error instanceof Error) || !error.message.includes('appointments_no_overlap')) throw error
      }
    }
  }
}
