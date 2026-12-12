-- CreateEnum
CREATE TYPE "OrderType" AS ENUM ('MESA', 'RETIRO', 'DELIVERY');

-- CreateEnum
CREATE TYPE "TableKind" AS ENUM ('MESA', 'RETIRO', 'DELIVERY');

-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'ON_THE_WAY';

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'DRIVER';

-- AlterTable
ALTER TABLE "DiningTable" ADD COLUMN     "kind" "TableKind" NOT NULL DEFAULT 'MESA';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "address" TEXT,
ADD COLUMN     "addressRef" TEXT,
ADD COLUMN     "channel" TEXT,
ADD COLUMN     "customerName" TEXT,
ADD COLUMN     "customerPhone" TEXT,
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "deliveryFeeCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "driverId" TEXT,
ADD COLUMN     "outAt" TIMESTAMP(3),
ADD COLUMN     "payNote" TEXT,
ADD COLUMN     "type" "OrderType" NOT NULL DEFAULT 'MESA',
ADD COLUMN     "zoneName" TEXT;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "deliveryEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "onlineEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pickupEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "whatsapp" TEXT;

-- CreateTable
CREATE TABLE "DeliveryZone" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "feeCents" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DeliveryZone_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeliveryZone_tenantId_idx" ON "DeliveryZone"("tenantId");

-- CreateIndex
CREATE INDEX "Order_tenantId_type_status_idx" ON "Order"("tenantId", "type", "status");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryZone" ADD CONSTRAINT "DeliveryZone_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
