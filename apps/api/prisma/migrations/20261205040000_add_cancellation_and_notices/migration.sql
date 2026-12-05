-- CreateEnum
CREATE TYPE "cancellation_actor" AS ENUM ('client', 'barber', 'manager', 'system');

-- CreateEnum
CREATE TYPE "notice_kind" AS ENUM ('appointment_cancelled');

-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "cancelled_at" TIMESTAMPTZ,
ADD COLUMN     "cancelled_by" "cancellation_actor",
ADD COLUMN     "cancelled_by_user_id" UUID,
ADD COLUMN     "refundable_percentage" SMALLINT;

-- CreateTable
CREATE TABLE "notices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "kind" "notice_kind" NOT NULL,
    "message" TEXT NOT NULL,
    "barbershop_id" UUID,
    "appointment_id" UUID,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notices_user_id_created_at_idx" ON "notices"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_cancelled_by_user_id_fkey" FOREIGN KEY ("cancelled_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notices" ADD CONSTRAINT "notices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Agendamentos já cancelados antes desta migration (pagamento online expirado ou que não abriu)
-- foram cancelados pelo sistema: recebem quando (a última atualização) e 100% recuperável.
UPDATE "appointments"
SET "cancelled_at" = "updated_at", "cancelled_by" = 'system', "refundable_percentage" = 100
WHERE "status" = 'cancelled' AND "cancelled_at" IS NULL;

-- Garantias de domínio no banco (manual; skill banco-migrations)
-- Cancelado ⇔ tem data e papel de quem cancelou; usuário só falta quando foi o sistema (expiração).
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_cancellation" CHECK (
  ("status" = 'cancelled') = ("cancelled_at" IS NOT NULL)
  AND ("cancelled_at" IS NULL OR "cancelled_by" IS NOT NULL)
  AND ("cancelled_by" IS NULL OR "cancelled_by" = 'system' OR "cancelled_by_user_id" IS NOT NULL)
);
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_refundable_percentage" CHECK (
  "refundable_percentage" IS NULL OR "refundable_percentage" BETWEEN 0 AND 100
);
