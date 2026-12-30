-- Expand only: all three columns are optional and unused by older code.
ALTER TABLE "ClassSession" ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancelReason" TEXT,
ADD COLUMN "cancelledById" TEXT;

CREATE INDEX "ClassSession_cancelledById_idx" ON "ClassSession"("cancelledById");

ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
