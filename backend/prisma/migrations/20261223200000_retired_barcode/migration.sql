-- A scan code that was taken out of use (card or phone lost, or the code replaced by staff). Expand only: a new table, nothing
-- existing changes. A retired code is never issued again, and scanning one tells staff "reported lost" instead of "not found".
-- Rollback: revert the PR; the table and its rows stay unused.

-- CreateEnum
CREATE TYPE "RetiredBarcodeReason" AS ENUM ('LOST_CARD', 'LOST_PHONE', 'STOLEN', 'OTHER', 'REASSIGNED');

-- CreateTable
CREATE TABLE "RetiredBarcode" (
    "id" TEXT NOT NULL,
    "barcode" TEXT NOT NULL,
    "reason" "RetiredBarcodeReason" NOT NULL,
    "retiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT DEFAULT '00000000-0000-4000-8000-000000000001',

    CONSTRAINT "RetiredBarcode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RetiredBarcode_userId_idx" ON "RetiredBarcode"("userId");

-- CreateIndex
CREATE INDEX "RetiredBarcode_organizationId_idx" ON "RetiredBarcode"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "RetiredBarcode_organizationId_barcode_key" ON "RetiredBarcode"("organizationId", "barcode");

-- AddForeignKey
ALTER TABLE "RetiredBarcode" ADD CONSTRAINT "RetiredBarcode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetiredBarcode" ADD CONSTRAINT "RetiredBarcode_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
