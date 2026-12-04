-- CreateEnum
CREATE TYPE "payment_provider" AS ENUM ('manual', 'stripe');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('pending', 'paid', 'failed', 'expired', 'refunded');

-- CreateEnum
CREATE TYPE "on_site_payment_method" AS ENUM ('cash', 'card', 'pix');

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "barbershop_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "provider" "payment_provider" NOT NULL,
    "provider_session_id" TEXT,
    "provider_payment_id" TEXT,
    "on_site_method" "on_site_payment_method",
    "amount_cents" INTEGER NOT NULL,
    "tip_cents" INTEGER NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'brl',
    "status" "payment_status" NOT NULL,
    "paid_at" TIMESTAMPTZ,
    "recorded_by_user_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payments_appointment_id_idx" ON "payments"("appointment_id");

-- CreateIndex
CREATE INDEX "payments_barbershop_id_created_at_idx" ON "payments"("barbershop_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_id_barbershop_id_key" ON "appointments"("id", "barbershop_id");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_appointment_id_barbershop_id_fkey" FOREIGN KEY ("appointment_id", "barbershop_id") REFERENCES "appointments"("id", "barbershop_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Garantias de domínio no banco (manual; skill banco-migrations)
ALTER TABLE "payments" ADD CONSTRAINT "payments_amounts" CHECK ("amount_cents" > 0 AND "tip_cents" >= 0);
-- Pagamento no local (manual) sempre diz a forma usada; o online nunca tem forma do local (R14).
ALTER TABLE "payments" ADD CONSTRAINT "payments_on_site_method" CHECK (("provider" = 'manual') = ("on_site_method" IS NOT NULL));
-- Pago (ou estornado depois de pago) tem data de pagamento.
ALTER TABLE "payments" ADD CONSTRAINT "payments_paid_at" CHECK ("status" NOT IN ('paid', 'refunded') OR "paid_at" IS NOT NULL);
-- Um agendamento tem no máximo um pagamento pago.
CREATE UNIQUE INDEX "payments_one_paid_per_appointment" ON "payments" ("appointment_id") WHERE ("status" = 'paid');
