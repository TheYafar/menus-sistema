-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "shareDescription" TEXT,
ADD COLUMN     "shareImageUrl" TEXT,
ADD COLUMN     "shareMessage" TEXT,
ADD COLUMN     "shareTitle" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "pinFails" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pinHash" TEXT,
ADD COLUMN     "pinLockedUntil" TIMESTAMP(3),
ADD COLUMN     "username" TEXT,
ALTER COLUMN "email" DROP NOT NULL;

-- CreateTable
CREATE TABLE "TenantSlugAlias" (
    "slug" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TenantSlugAlias_pkey" PRIMARY KEY ("slug")
);

-- CreateIndex
CREATE INDEX "TenantSlugAlias_tenantId_idx" ON "TenantSlugAlias"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "User_tenantId_username_key" ON "User"("tenantId", "username");

-- AddForeignKey
ALTER TABLE "TenantSlugAlias" ADD CONSTRAINT "TenantSlugAlias_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

