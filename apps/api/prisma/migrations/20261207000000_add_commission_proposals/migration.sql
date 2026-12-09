-- Proposta de comissão (spec 003, R18b, R18c; ADR-0025). Só expand: coluna com padrão e valores novos
-- de enum; as ativações que já existem continuam valendo (automáticas).

-- CreateEnum
CREATE TYPE "commission_acceptance" AS ENUM ('automatic', 'pending', 'accepted', 'declined');

-- AlterEnum
ALTER TYPE "notice_kind" ADD VALUE 'commission_activated';

-- AlterEnum
ALTER TYPE "notice_kind" ADD VALUE 'commission_proposed';

-- AlterTable
ALTER TABLE "commission_activations" ADD COLUMN     "acceptance" "commission_acceptance" NOT NULL DEFAULT 'automatic',
ADD COLUMN     "responded_at" TIMESTAMPTZ;

-- Garantias de domínio no banco (manual; skill banco-migrations)
-- Respondida (aceita ou recusada) ⇔ tem a data da resposta.
ALTER TABLE "commission_activations" ADD CONSTRAINT "commission_activations_response" CHECK (
  ("acceptance" IN ('accepted', 'declined')) = ("responded_at" IS NOT NULL)
);
