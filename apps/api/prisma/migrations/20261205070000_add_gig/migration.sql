-- Diária como vínculo do tipo diária (spec 004, R17, R18; ADR-0026). Só expand: colunas novas com
-- padrão ou nulas e valores novos de enum; nada existente muda de sentido.

-- CreateEnum
CREATE TYPE "membership_kind" AS ENUM ('fixed', 'gig');

-- AlterEnum
ALTER TYPE "invitation_kind" ADD VALUE 'gig';

-- AlterEnum
ALTER TYPE "notice_kind" ADD VALUE 'gig_invitation';

-- AlterTable
ALTER TABLE "barber_memberships" ADD COLUMN     "kind" "membership_kind" NOT NULL DEFAULT 'fixed';

-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "commission_rule_id" UUID,
ADD COLUMN     "gig_date" DATE,
ADD COLUMN     "gig_end_minute" SMALLINT,
ADD COLUMN     "gig_start_minute" SMALLINT;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_commission_rule_id_barbershop_id_fkey" FOREIGN KEY ("commission_rule_id", "barbershop_id") REFERENCES "commission_rules"("id", "barbershop_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Garantias de domínio no banco (manual; skill banco-migrations). Os CHECKs não citam os valores
-- novos de enum: valor acrescentado por ADD VALUE não pode ser usado na mesma transação.
-- Diária nunca é exclusiva.
ALTER TABLE "barber_memberships" ADD CONSTRAINT "barber_memberships_gig_not_exclusive" CHECK ("kind" = 'fixed' OR NOT "is_exclusive");
-- Campos da diária: todos ou nenhum, e todos só no convite de diária.
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_gig_terms" CHECK (
  num_nulls("gig_date", "gig_start_minute", "gig_end_minute", "commission_rule_id")
    = CASE WHEN "kind" IN ('barber', 'manager') THEN 4 ELSE 0 END
);
-- Período da diária: mesmas regras da disponibilidade (mesmo dia, de 15 em 15 minutos).
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_gig_minutes" CHECK (
  "gig_start_minute" IS NULL OR (
    "gig_start_minute" >= 0 AND "gig_end_minute" <= 1440 AND "gig_start_minute" < "gig_end_minute"
    AND "gig_start_minute" % 15 = 0 AND "gig_end_minute" % 15 = 0
  )
);
