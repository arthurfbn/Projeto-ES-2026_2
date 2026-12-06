-- AlterEnum
ALTER TYPE "notice_kind" ADD VALUE 'reschedule_proposed';

-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "proposed_at" TIMESTAMPTZ,
ADD COLUMN     "proposed_ends_at" TIMESTAMPTZ,
ADD COLUMN     "proposed_starts_at" TIMESTAMPTZ,
ADD COLUMN     "rescheduled_at" TIMESTAMPTZ;



-- Garantias de domínio no banco (manual; skill banco-migrations)
-- Proposta de remarcação: ou não existe, ou tem início, fim e data, com a mesma duração do agendamento.
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_reschedule_proposal" CHECK (
  ("proposed_starts_at" IS NULL AND "proposed_ends_at" IS NULL AND "proposed_at" IS NULL)
  OR (
    "proposed_starts_at" IS NOT NULL AND "proposed_at" IS NOT NULL
    AND "proposed_ends_at" = "proposed_starts_at" + make_interval(mins => "duration_minutes")
  )
);

-- Spec 004, R11 e R15: a reserva cobre o horário atual e, se houver, o proposto pelo barbeiro. Uma
-- EXCLUDE não compara duas tabelas, então a proposta mora no próprio agendamento e a constraint
-- compara os dois intervalos de cada linha como um multirange (Postgres 14+).
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_no_overlap";
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_overlap" EXCLUDE USING gist (
  "barber_user_id" WITH =,
  (CASE
    WHEN "proposed_starts_at" IS NULL THEN tstzmultirange(tstzrange("starts_at", "ends_at", '[)'))
    ELSE tstzmultirange(tstzrange("starts_at", "ends_at", '[)'), tstzrange("proposed_starts_at", "proposed_ends_at", '[)'))
  END) WITH &&
) WHERE ("status" IN ('pending', 'confirmed', 'in_progress'));
