-- CreateTable
CREATE TABLE "schedule_closures" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "barbershop_id" UUID,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "ends_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schedule_closures_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "schedule_closures_user_id_ends_at_idx" ON "schedule_closures"("user_id", "ends_at");

-- AddForeignKey
ALTER TABLE "schedule_closures" ADD CONSTRAINT "schedule_closures_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_closures" ADD CONSTRAINT "schedule_closures_barbershop_id_fkey" FOREIGN KEY ("barbershop_id") REFERENCES "barbershops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Garantias de domínio no banco (manual; skill banco-migrations)
ALTER TABLE "schedule_closures" ADD CONSTRAINT "schedule_closures_period" CHECK ("ends_at" > "starts_at");
