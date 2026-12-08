import { buildApp } from './app'
import {
  createAgendaModule,
  createAppointmentPaymentState,
  createAppointmentSummaries,
  createAttendanceCounts,
  createGigSchedule,
  createReviewRatings,
} from './modules/agenda'
import { createNoticePublisher, createNoticesModule } from './modules/avisos'
import {
  createBarbershopProfilesQuery,
  createBarbershopsModule,
  createBookingCatalog,
  createCommissionCatalog,
} from './modules/barbearias'
import { createCommissionLedger, createCommissionsModule, createGigCommissions } from './modules/comissoes'
import {
  createCancellationSettlement,
  createDebtCheck,
  createNoShowSettlement,
  createOnlineCheckout,
  createPaymentsModule,
  createPaymentTips,
  createStripeEventParser,
  createStripeGateway,
} from './modules/pagamentos'
import { createIdentityModule, createUserDirectory } from './modules/identidade'
import { systemClock } from './shared/clock'
import { loadConfig } from './shared/config'
import { createDb } from './shared/db/prisma'
import { createPrismaDatabaseProbe } from './shared/db/prisma-database-probe'
import { createConsoleErrorReporter, type ErrorReporter } from './shared/observability/error-reporter'
import { createSentryErrorReporter } from './shared/observability/sentry-error-reporter'

// Desenvolvimento local: carrega apps/api/.env se existir; variáveis já definidas no ambiente têm prioridade.
// Feito aqui e não com a flag --env-file, que falha sob `pnpm --parallel` no Windows.
try {
  process.loadEnvFile()
} catch {
  // sem .env: variáveis vêm do ambiente (CI, Railway)
}

// Composição: único lugar que escolhe adapters concretos a partir da configuração (ADR-0017).
const config = loadConfig()
const db = createDb(config.databaseUrl)

const logger = {
  level: config.logLevel,
  // Nunca logar segredos (skill seguranca-authz).
  redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
}

let errorReporter: ErrorReporter = createConsoleErrorReporter((obj, msg) => console.error(msg, obj))
if (config.sentryDsn) {
  errorReporter = createSentryErrorReporter({
    dsn: config.sentryDsn,
    environment: config.env,
    release: config.version,
  })
}

const identity = createIdentityModule({ db, clock: systemClock, profiles: createBarbershopProfilesQuery(db) })
const users = createUserDirectory(db)
// Stripe de teste (ADR-0007): sem as chaves, o pagamento online responde "indisponível".
const paymentGateway = config.stripe ? createStripeGateway(config.stripe.secretKey) : null
const notices = createNoticePublisher(db)
const agendaOptions = {
  db,
  clock: systemClock,
  requireUser: identity.requireUser,
  catalog: createBookingCatalog(db),
  users,
  notices,
  checkout: createOnlineCheckout({ db, clock: systemClock, gateway: paymentGateway }),
  commissions: createCommissionLedger(db),
  settlement: createCancellationSettlement({ db, clock: systemClock, gateway: paymentGateway }),
  noShows: createNoShowSettlement({ db, clock: systemClock, gateway: paymentGateway }),
  errors: errorReporter,
  debts: createDebtCheck(db),
}

const app = await buildApp({
  probe: createPrismaDatabaseProbe(db),
  errorReporter,
  version: config.version,
  logger,
  allowedOrigins: config.webOrigins,
  modules: [
    identity,
    createBarbershopsModule({
      db,
      clock: systemClock,
      requireUser: identity.requireUser,
      users,
      // Diária (ADR-0026): o aceite fecha a agenda (agenda) e ativa a regra (comissões).
      gig: { schedule: createGigSchedule(agendaOptions), commissions: createGigCommissions(db), notices, errors: errorReporter },
    }),
    createAgendaModule(agendaOptions),
    createPaymentsModule({
      db,
      clock: systemClock,
      parsers: { stripe: config.stripe ? createStripeEventParser(config.stripe.webhookSecret) : null },
      appointments: createAppointmentPaymentState(db, systemClock),
      summaries: createAppointmentSummaries({ db, catalog: createBookingCatalog(db) }),
      requireUser: identity.requireUser,
      catalog: createBookingCatalog(db),
      users,
      gateway: paymentGateway,
    }),
    createCommissionsModule({
      db,
      clock: systemClock,
      requireUser: identity.requireUser,
      catalog: createCommissionCatalog(db),
      users,
      tips: createPaymentTips(db),
      ratings: createReviewRatings(db),
      attendance: createAttendanceCounts(db),
      notices,
    }),
    createNoticesModule({ db, requireUser: identity.requireUser }),
  ],
})

async function shutdown(signal: string) {
  app.log.info({ signal }, 'encerrando')
  await app.close()
  await db.$disconnect()
  await errorReporter.flush()
  process.exit(0)
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))

await app.listen({ host: config.host, port: config.port })
