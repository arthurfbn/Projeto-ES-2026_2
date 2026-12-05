-- CreateEnum
CREATE TYPE "commission_kind" AS ENUM ('percentage', 'fixed', 'tiered');

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "barbershop_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "service_id" UUID,
    "kind" "commission_kind" NOT NULL,
    "percentage_bp" INTEGER,
    "fixed_cents" INTEGER,
    "tiers" JSONB,
    "duration_days" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_activations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "barbershop_id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "commission_activations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "commission_rules_barbershop_id_created_at_idx" ON "commission_rules"("barbershop_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "commission_rules_id_barbershop_id_key" ON "commission_rules"("id", "barbershop_id");

-- CreateIndex
CREATE INDEX "commission_activations_membership_id_starts_on_idx" ON "commission_activations"("membership_id", "starts_on");

-- CreateIndex
CREATE INDEX "commission_activations_rule_id_idx" ON "commission_activations"("rule_id");

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_barbershop_id_fkey" FOREIGN KEY ("barbershop_id") REFERENCES "barbershops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_service_id_barbershop_id_fkey" FOREIGN KEY ("service_id", "barbershop_id") REFERENCES "services"("id", "barbershop_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_activations" ADD CONSTRAINT "commission_activations_rule_id_barbershop_id_fkey" FOREIGN KEY ("rule_id", "barbershop_id") REFERENCES "commission_rules"("id", "barbershop_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_activations" ADD CONSTRAINT "commission_activations_membership_id_barbershop_id_fkey" FOREIGN KEY ("membership_id", "barbershop_id") REFERENCES "barber_memberships"("id", "barbershop_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Garantias de domínio no banco (manual; skill banco-migrations)
-- Cada tipo usa só os seus campos (R18).
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_terms" CHECK (
  ("kind" = 'percentage' AND "percentage_bp" IS NOT NULL AND "fixed_cents" IS NULL AND "tiers" IS NULL)
  OR ("kind" = 'fixed' AND "fixed_cents" IS NOT NULL AND "percentage_bp" IS NULL AND "tiers" IS NULL)
  OR ("kind" = 'tiered' AND "tiers" IS NOT NULL AND "percentage_bp" IS NULL AND "fixed_cents" IS NULL)
);
-- Percentual de 0 a 100% em pontos-base; fixa maior que zero; faixas numa lista não vazia.
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_percentage" CHECK ("percentage_bp" BETWEEN 0 AND 10000);
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_fixed" CHECK ("fixed_cents" > 0);
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_tiers" CHECK (
  jsonb_typeof("tiers") = 'array' AND jsonb_array_length("tiers") > 0
);
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_name_not_blank" CHECK (length(btrim("name")) > 0);
-- Duração nula = sem fim; senão, pelo menos um dia (R18a).
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_duration" CHECK ("duration_days" IS NULL OR "duration_days" >= 1);
-- Ativação: o fim nunca é antes do início. Sobreposição é permitida de propósito: a precedência
-- do ADR-0025 decide qual ativação vale em cada atendimento.
ALTER TABLE "commission_activations" ADD CONSTRAINT "commission_activations_validity" CHECK (
  "ends_on" IS NULL OR "ends_on" >= "starts_on"
);
