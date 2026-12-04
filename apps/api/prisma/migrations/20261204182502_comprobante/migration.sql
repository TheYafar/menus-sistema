-- CreateTable
CREATE TABLE "Comprobante" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Comprobante_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Comprobante_paymentId_key" ON "Comprobante"("paymentId");

-- CreateIndex
CREATE INDEX "Comprobante_createdAt_idx" ON "Comprobante"("createdAt");

-- AddForeignKey
ALTER TABLE "Comprobante" ADD CONSTRAINT "Comprobante_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
