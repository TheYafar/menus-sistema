-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "waEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "waEventos" TEXT NOT NULL DEFAULT 'RECIBIDO,LISTO,EN_CAMINO,ENTREGADO',
ADD COLUMN     "waPhoneNumberId" TEXT,
ADD COLUMN     "waTemplate" TEXT,
ADD COLUMN     "waTemplateLang" TEXT NOT NULL DEFAULT 'es',
ADD COLUMN     "waTokenEnc" TEXT;

-- CreateTable
CREATE TABLE "WhatsappMensaje" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orderId" TEXT,
    "to" TEXT NOT NULL,
    "evento" TEXT NOT NULL,
    "via" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsappMensaje_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WhatsappMensaje_tenantId_createdAt_idx" ON "WhatsappMensaje"("tenantId", "createdAt");

-- AddForeignKey
ALTER TABLE "WhatsappMensaje" ADD CONSTRAINT "WhatsappMensaje_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
