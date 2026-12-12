-- DropForeignKey
ALTER TABLE "CashMovement" DROP CONSTRAINT "CashMovement_shiftId_fkey";

-- DropForeignKey
ALTER TABLE "Cobro" DROP CONSTRAINT "Cobro_shiftId_fkey";

-- AddForeignKey
ALTER TABLE "Cobro" ADD CONSTRAINT "Cobro_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CashShift"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CashShift"("id") ON DELETE CASCADE ON UPDATE CASCADE;
