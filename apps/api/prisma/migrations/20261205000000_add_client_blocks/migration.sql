-- CreateEnum
CREATE TYPE "client_block_scope" AS ENUM ('barbershop', 'barber');

-- CreateTable
CREATE TABLE "client_blocks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "barbershop_id" UUID NOT NULL,
    "scope" "client_block_scope" NOT NULL,
    "barber_user_id" UUID,
    "client_user_id" UUID NOT NULL,
    "charge_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "client_blocks_barbershop_id_client_user_id_idx" ON "client_blocks"("barbershop_id", "client_user_id");

-- AddForeignKey
ALTER TABLE "client_blocks" ADD CONSTRAINT "client_blocks_barber_user_id_fkey" FOREIGN KEY ("barber_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_blocks" ADD CONSTRAINT "client_blocks_client_user_id_fkey" FOREIGN KEY ("client_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_blocks" ADD CONSTRAINT "client_blocks_charge_id_fkey" FOREIGN KEY ("charge_id") REFERENCES "outstanding_charges"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_blocks" ADD CONSTRAINT "client_blocks_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Garantias de domínio no banco (manual; skill banco-migrations)
-- R10: bloqueio de barbeiro tem o barbeiro; o da barbearia, não.
ALTER TABLE "client_blocks" ADD CONSTRAINT "client_blocks_scope" CHECK (
  ("scope" = 'barber') = ("barber_user_id" IS NOT NULL)
);
-- No máximo um bloqueio da barbearia e um por barbeiro para o mesmo cliente.
CREATE UNIQUE INDEX "client_blocks_one_per_barbershop" ON "client_blocks"("barbershop_id", "client_user_id")
  WHERE "scope" = 'barbershop';
CREATE UNIQUE INDEX "client_blocks_one_per_barber" ON "client_blocks"("barbershop_id", "client_user_id", "barber_user_id")
  WHERE "scope" = 'barber';
