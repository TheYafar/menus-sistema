-- CreateEnum
CREATE TYPE "RateMode" AS ENUM ('BCV', 'MANUAL');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledById" TEXT;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "rateMode" "RateMode" NOT NULL DEFAULT 'BCV';

-- CreateTable
CREATE TABLE "BcvRate" (
    "fechaValor" DATE NOT NULL,
    "rateBsCents" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BcvRate_pkey" PRIMARY KEY ("fechaValor")
);
