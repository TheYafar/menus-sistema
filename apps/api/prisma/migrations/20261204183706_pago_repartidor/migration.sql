-- AlterTable
ALTER TABLE "DeliveryZone" ADD COLUMN     "driverPayCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "driverPayCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "payoutId" TEXT;

-- CreateTable
CREATE TABLE "DriverPayout" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "driverId" TEXT,
    "driverName" TEXT NOT NULL,
    "entregas" INTEGER NOT NULL,
    "ganadoCents" INTEGER NOT NULL,
    "ajusteCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL,
    "note" TEXT,
    "cashMovementId" TEXT,
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DriverPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DriverPayout_tenantId_createdAt_idx" ON "DriverPayout"("tenantId", "createdAt");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "DriverPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverPayout" ADD CONSTRAINT "DriverPayout_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverPayout" ADD CONSTRAINT "DriverPayout_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Al empezar, el repartidor gana lo que se cobra de delivery en cada zona (se puede cambiar).
UPDATE "DeliveryZone" SET "driverPayCents" = "feeCents";
UPDATE "Order" SET "driverPayCents" = "deliveryFeeCents" WHERE "type" = 'DELIVERY';
