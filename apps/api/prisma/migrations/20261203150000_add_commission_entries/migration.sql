-- CreateTable
CREATE TABLE "commission_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "barbershop_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "attended_on" DATE NOT NULL,
    "base_cents" INTEGER NOT NULL,
    "commission_cents" INTEGER NOT NULL,
    "rule_id" UUID,
    "activation_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "commission_entries_appointment_id_key" ON "commission_entries"("appointment_id");

-- CreateIndex
CREATE INDEX "commission_entries_membership_id_attended_on_idx" ON "commission_entries"("membership_id", "attended_on");

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_membership_id_barbershop_id_fkey" FOREIGN KEY ("membership_id", "barbershop_id") REFERENCES "barber_memberships"("id", "barbershop_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_service_id_barbershop_id_fkey" FOREIGN KEY ("service_id", "barbershop_id") REFERENCES "services"("id", "barbershop_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_rule_id_barbershop_id_fkey" FOREIGN KEY ("rule_id", "barbershop_id") REFERENCES "commission_rules"("id", "barbershop_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_activation_id_fkey" FOREIGN KEY ("activation_id") REFERENCES "commission_activations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Garantias de domínio no banco (manual; skill banco-migrations)
-- Valores em centavos, nunca negativos (R19).
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_amounts" CHECK (
  "base_cents" >= 0 AND "commission_cents" >= 0
);
-- Regra e ativação andam juntas; "sem regra" é lançamento de valor zero (R20).
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_rule" CHECK (
  ("rule_id" IS NULL) = ("activation_id" IS NULL)
  AND ("rule_id" IS NOT NULL OR "commission_cents" = 0)
);
