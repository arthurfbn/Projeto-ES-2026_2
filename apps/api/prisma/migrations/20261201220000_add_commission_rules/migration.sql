-- CreateEnum
CREATE TYPE "commission_kind" AS ENUM ('percentage', 'fixed', 'tiered');

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "barbershop_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "service_id" UUID,
    "kind" "commission_kind" NOT NULL,
    "percentage_bp" INTEGER,
    "fixed_cents" INTEGER,
    "tiers" JSONB,
    "valid_from" DATE NOT NULL,
    "valid_until" DATE,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "commission_rules_membership_id_idx" ON "commission_rules"("membership_id");

-- CreateIndex
CREATE INDEX "commission_rules_service_id_idx" ON "commission_rules"("service_id");

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_membership_id_barbershop_id_fkey" FOREIGN KEY ("membership_id", "barbershop_id") REFERENCES "barber_memberships"("id", "barbershop_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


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
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_validity" CHECK (
  "valid_until" IS NULL OR "valid_until" >= "valid_from"
);
-- R18: no mesmo vínculo, a regra geral não cruza outra geral, nem a do serviço outra do mesmo serviço.
-- service_id nulo (geral) vira um uuid fixo só para comparar; daterange '[]' = datas inclusivas, fim nulo = sem fim.
-- btree_gist já foi criada (allowed_shifts).
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_no_overlap" EXCLUDE USING gist (
  "membership_id" WITH =,
  (COALESCE("service_id", '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
  daterange("valid_from", "valid_until", '[]') WITH &&
);
