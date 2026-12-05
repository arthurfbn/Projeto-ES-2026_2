-- CreateEnum
CREATE TYPE "charge_dispute_status" AS ENUM ('open', 'accepted', 'rejected');

-- CreateTable
CREATE TABLE "charge_disputes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "barbershop_id" UUID NOT NULL,
    "charge_id" UUID NOT NULL,
    "client_user_id" UUID NOT NULL,
    "note" TEXT,
    "status" "charge_dispute_status" NOT NULL DEFAULT 'open',
    "decided_by_user_id" UUID,
    "decided_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "charge_disputes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "charge_disputes_barbershop_id_status_idx" ON "charge_disputes"("barbershop_id", "status");

-- CreateIndex
CREATE INDEX "charge_disputes_charge_id_idx" ON "charge_disputes"("charge_id");

-- AddForeignKey
ALTER TABLE "charge_disputes" ADD CONSTRAINT "charge_disputes_charge_id_fkey" FOREIGN KEY ("charge_id") REFERENCES "outstanding_charges"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge_disputes" ADD CONSTRAINT "charge_disputes_client_user_id_fkey" FOREIGN KEY ("client_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge_disputes" ADD CONSTRAINT "charge_disputes_decided_by_user_id_fkey" FOREIGN KEY ("decided_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Garantias de domínio no banco (manual; skill banco-migrations)
-- R12: no máximo uma contestação aberta por cobrança.
CREATE UNIQUE INDEX "charge_disputes_one_open_per_charge" ON "charge_disputes"("charge_id") WHERE "status" = 'open';
-- Decidida tem quem decidiu e quando; aberta, não.
ALTER TABLE "charge_disputes" ADD CONSTRAINT "charge_disputes_decision" CHECK (
  ("status" = 'open') = ("decided_by_user_id" IS NULL AND "decided_at" IS NULL)
);
-- Comentário opcional, não vazio e curto.
ALTER TABLE "charge_disputes" ADD CONSTRAINT "charge_disputes_note" CHECK (
  "note" IS NULL OR (length(btrim("note")) > 0 AND length("note") <= 300)
);
