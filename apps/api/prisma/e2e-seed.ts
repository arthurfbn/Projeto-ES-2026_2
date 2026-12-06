import { createArgon2PasswordHasher } from '../src/modules/identidade/adapters/argon2-password-hasher'
import { createDb } from '../src/shared/db/prisma'
import { DEMO_EMAIL_DOMAIN, seedDemo } from '../src/shared/db/demo-seed'

/**
 * Dados do E2E (spec 004, R22): banco limpo, seed da demo e dois agendamentos com horário relativo
 * a agora, que a seed fixa não consegue ter:
 * - João Souza atende Ana Beatriz Costa (cliente01) na Navalha daqui a no máximo 15 min (já dá para iniciar);
 * - Carlos Melo atende Bruno Teixeira (cliente02) na Capital daqui a ~3h, agendado há 3 dias (cancelar agora = 25%).
 *
 * APAGA O BANCO: só roda com DATABASE_URL apontando para um banco `*_e2e` no localhost (o
 * playwright.config.ts passa o `shavey_e2e`).
 */

try {
  process.loadEnvFile()
} catch {
  // sem .env: variáveis vêm do ambiente
}

const databaseUrl = process.env.DATABASE_URL ?? ''
const password = process.env.E2E_PASSWORD ?? ''
const { host, database } = (() => {
  try {
    const url = new URL(databaseUrl)
    return { host: url.hostname, database: url.pathname.slice(1) }
  } catch {
    return { host: '', database: '' }
  }
})()
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  throw new Error(`e2e-seed apaga o banco: recusado para o host "${host || '(vazio)'}". Use o Postgres local.`)
}
if (!database.endsWith('_e2e')) {
  throw new Error(`e2e-seed apaga o banco: recusado para "${database || '(vazio)'}". Use um banco *_e2e (pnpm e2e já faz isso).`)
}
if (password.length < 8) throw new Error('Defina E2E_PASSWORD (pelo menos 8 caracteres).')

const MINUTE = 60_000
const STEP = 15 * MINUTE
const email = (login: string) => `${login}@${DEMO_EMAIL_DOMAIN}`

const db = createDb(databaseUrl)
try {
  await db.$executeRaw`TRUNCATE TABLE schedule_closures, notices, payments, appointments, barber_availabilities, barber_services, allowed_shifts, invitations, services, barber_memberships, barbershop_managers, barbershops, sessions, users CASCADE`
  await seedDemo(db, await createArgon2PasswordHasher().hash(password))

  const now = Date.now()
  const nextStep = (at: number) => new Date(Math.ceil(at / STEP) * STEP)

  async function appointment(input: { client: string; barber: string; shop: string; service: string; startsAt: Date; bookedAt: Date }) {
    const [client, barber] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { email: email(input.client) } }),
      db.user.findUniqueOrThrow({ where: { email: email(input.barber) } }),
    ])
    const shop = await db.barbershop.findFirstOrThrow({ where: { name: input.shop } })
    const membership = await db.barberMembership.findFirstOrThrow({ where: { barbershopId: shop.id, userId: barber.id } })
    const service = await db.service.findFirstOrThrow({ where: { barbershopId: shop.id, name: input.service } })
    const own = await db.barberService.findFirstOrThrow({ where: { membershipId: membership.id, serviceId: service.id } })
    const priceCents = own.priceCents ?? service.priceCents
    const durationMinutes = own.durationMinutes ?? service.durationMinutes
    await db.appointment.create({
      data: {
        barbershopId: shop.id,
        clientUserId: client.id,
        barberUserId: barber.id,
        membershipId: membership.id,
        serviceId: service.id,
        startsAt: input.startsAt,
        endsAt: new Date(input.startsAt.getTime() + durationMinutes * MINUTE),
        priceCents,
        durationMinutes,
        paymentMethod: 'on_site',
        status: 'confirmed',
        createdAt: input.bookedAt,
      },
    })
  }

  await appointment({
    client: 'cliente01',
    barber: 'joao.souza',
    shop: 'Barbearia Navalha',
    service: 'Corte',
    startsAt: nextStep(now),
    bookedAt: new Date(now - 60 * MINUTE),
  })
  await appointment({
    client: 'cliente02',
    barber: 'carlos.melo',
    shop: 'Barbearia Capital',
    service: 'corte',
    startsAt: nextStep(now + 3 * 60 * MINUTE),
    bookedAt: new Date(now - 3 * 24 * 60 * MINUTE),
  })
  console.log('Dados do E2E prontos.')
} finally {
  await db.$disconnect()
}
