-- AlterTable (expand: coluna nova com padrão; regras existentes passam a valer todos os dias)
ALTER TABLE "commission_rules" ADD COLUMN     "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];


-- Garantias de domínio no banco (manual; skill banco-migrations)
-- #82: dias da semana de 0 (domingo) a 6 (sábado); vazio = todos os dias. Nunca nulo.
ALTER TABLE "commission_rules" ALTER COLUMN "weekdays" SET NOT NULL;
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_weekdays" CHECK (
  "weekdays" <@ ARRAY[0, 1, 2, 3, 4, 5, 6] AND cardinality("weekdays") < 7
);
