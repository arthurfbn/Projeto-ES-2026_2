-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "outstanding_charge_id" UUID;

-- CreateIndex
CREATE INDEX "payments_outstanding_charge_id_idx" ON "payments"("outstanding_charge_id");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_outstanding_charge_id_fkey" FOREIGN KEY ("outstanding_charge_id") REFERENCES "outstanding_charges"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
