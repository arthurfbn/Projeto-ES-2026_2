import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createDb } from './prisma'
import { HISTORY_MARKER_ID, LATE_CANCEL_CLIENT, OPEN_CHARGE_CLIENT, OPEN_CHARGE_SHOP, seedDemoHistory } from './demo-history'
import { DEMO_EMAIL_DOMAIN, DEMO_START, seedDemo } from './demo-seed'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória nos testes de integração')
const db = createDb(databaseUrl)

/** Quarta, 09/12/2026, 15:00 em São Paulo: o dia da apresentação. */
const now = new Date('2026-12-09T15:00:00-03:00')
const todayStart = new Date('2026-12-09T00:00:00-03:00')

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE TABLE schedule_closures, notices, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
  await seedDemo(db, 'hash-de-teste')
})

afterAll(async () => {
  await db.$disconnect()
})

const user = (login: string) => db.user.findUniqueOrThrow({ where: { email: `${login}@${DEMO_EMAIL_DOMAIN}` } })

describe('histórico da demo (spec 004, R24)', () => {
  it('cria atendimentos concluídos entre o início da demo e ontem, cada um pago e com a comissão de 40%', async () => {
    expect(await seedDemoHistory(db, now)).toBe(true)

    const completed = await db.appointment.findMany({
      where: { status: 'completed' },
      select: { startsAt: true, priceCents: true, payments: { select: { status: true, amountCents: true } }, commissionEntry: true },
    })
    expect(completed.length).toBeGreaterThan(100)
    for (const appointment of completed) {
      expect(appointment.startsAt >= new Date(`${DEMO_START}T00:00:00-03:00`)).toBe(true)
      expect(appointment.startsAt < todayStart).toBe(true)
      expect(appointment.payments).toEqual([{ status: 'paid', amountCents: appointment.priceCents }])
      expect(appointment.commissionEntry?.baseCents).toBe(appointment.priceCents)
      expect(appointment.commissionEntry?.commissionCents).toBe(appointment.priceCents * 0.4)
    }
  })

  it('tem avaliações, gorjetas, cancelamentos e não comparecimentos para os painéis', async () => {
    await seedDemoHistory(db, now)

    expect(await db.review.count()).toBeGreaterThan(30)
    expect(await db.payment.count({ where: { tipCents: { gt: 0 } } })).toBeGreaterThan(10)
    expect(await db.appointment.count({ where: { status: 'cancelled' } })).toBeGreaterThan(5)
    expect(await db.appointment.count({ where: { status: 'no_show' } })).toBeGreaterThan(0)
  })

  it(`só ${OPEN_CHARGE_CLIENT} fica com cobrança em aberto; as outras foram quitadas no local`, async () => {
    await seedDemoHistory(db, now)

    const open = await db.outstandingCharge.findMany({
      where: { status: 'open' },
      select: { clientUserId: true, reason: true, barbershopId: true },
    })
    const navalha = await db.barbershop.findFirstOrThrow({ where: { name: OPEN_CHARGE_SHOP } })
    expect(open).toEqual([{ clientUserId: (await user(OPEN_CHARGE_CLIENT)).id, reason: 'no_show', barbershopId: navalha.id }])
    const settled = await db.outstandingCharge.findMany({
      where: { status: 'settled' },
      select: { amountCents: true, payments: { select: { amountCents: true, status: true } } },
    })
    for (const charge of settled) expect(charge.payments).toEqual([{ amountCents: charge.amountCents, status: 'paid' }])
  })

  it('deixa atendimentos de hoje para o Carlos concluir ao vivo, dentro da disponibilidade', async () => {
    await seedDemoHistory(db, now)

    const carlos = await user('carlos.melo')
    const capital = await db.barbershop.findFirstOrThrow({ where: { name: 'Barbearia Capital' } })
    const today = await db.appointment.findMany({
      where: { barberUserId: carlos.id, status: 'confirmed', startsAt: { gte: todayStart } },
      select: { barbershopId: true },
    })
    // Na quarta, o Carlos está na Capital à tarde (14:00–19:00): 15h, 16h, 17h e 18h.
    expect(today.map((appointment) => appointment.barbershopId)).toEqual(Array(4).fill(capital.id))
  })

  it('deixa para cliente06 um agendamento feito há 3 dias, amanhã às 11:00, para o cancelamento tardio de 75%', async () => {
    await seedDemoHistory(db, now)

    const client = await user(LATE_CANCEL_CLIENT)
    const [late] = await db.appointment.findMany({
      where: { clientUserId: client.id, status: 'confirmed', startsAt: { gte: todayStart } },
      select: { startsAt: true, createdAt: true },
    })
    expect(late?.startsAt).toEqual(new Date('2026-12-10T11:00:00-03:00'))
    // R2: feito com 24h ou mais; cancelado às 21:00 da véspera (14h antes), cai na faixa de 75%.
    expect((late?.startsAt.getTime() ?? 0) - (late?.createdAt.getTime() ?? 0)).toBeGreaterThanOrEqual(24 * 60 * 60_000)
    const presentation = new Date('2026-12-09T21:00:00-03:00')
    const noticeHours = ((late?.startsAt.getTime() ?? 0) - presentation.getTime()) / (60 * 60_000)
    expect(noticeHours).toBeGreaterThan(12)
    expect(noticeHours).toBeLessThan(24)
  })

  it('rodar de novo não duplica nada', async () => {
    await seedDemoHistory(db, now)
    const appointments = await db.appointment.count()

    expect(await seedDemoHistory(db, now)).toBe(false)
    expect(await db.appointment.count()).toBe(appointments)
    expect(await db.appointment.count({ where: { id: HISTORY_MARKER_ID } })).toBe(1)
  })
})
