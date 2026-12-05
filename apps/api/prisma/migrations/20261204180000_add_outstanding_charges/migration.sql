-- CreateEnum
CREATE TYPE "outstanding_charge_reason" AS ENUM ('late_cancellation', 'no_show');

-- CreateEnum
CREATE TYPE "outstanding_charge_status" AS ENUM ('open', 'settled');

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "refunded_at" TIMESTAMPTZ,
ADD COLUMN     "refunded_cents" INTEGER;

-- CreateTable
CREATE TABLE "outstanding_charges" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "barbershop_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "client_user_id" UUID NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "reason" "outstanding_charge_reason" NOT NULL,
    "status" "outstanding_charge_status" NOT NULL DEFAULT 'open',
    "settled_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "outstanding_charges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "outstanding_charges_appointment_id_key" ON "outstanding_charges"("appointment_id");

-- CreateIndex
CREATE INDEX "outstanding_charges_client_user_id_status_idx" ON "outstanding_charges"("client_user_id", "status");

-- CreateIndex
CREATE INDEX "outstanding_charges_barbershop_id_status_idx" ON "outstanding_charges"("barbershop_id", "status");

-- AddForeignKey
ALTER TABLE "outstanding_charges" ADD CONSTRAINT "outstanding_charges_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outstanding_charges" ADD CONSTRAINT "outstanding_charges_client_user_id_fkey" FOREIGN KEY ("client_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Garantias de domínio no banco (manual; skill banco-migrations)
-- R7: cobrança de valor positivo (0 não vira cobrança); quitada tem data, aberta não.
ALTER TABLE "outstanding_charges" ADD CONSTRAINT "outstanding_charges_amount" CHECK ("amount_cents" > 0);
ALTER TABLE "outstanding_charges" ADD CONSTRAINT "outstanding_charges_settled" CHECK (
  ("status" = 'settled') = ("settled_at" IS NOT NULL)
);
-- R6: reembolso positivo, nunca acima do que foi pago, e só em pagamento reembolsado.
ALTER TABLE "payments" ADD CONSTRAINT "payments_refund" CHECK (
  ("refunded_cents" IS NULL AND "refunded_at" IS NULL)
  OR ("status" = 'refunded' AND "refunded_cents" > 0 AND "refunded_cents" <= "amount_cents" + "tip_cents" AND "refunded_at" IS NOT NULL)
);
