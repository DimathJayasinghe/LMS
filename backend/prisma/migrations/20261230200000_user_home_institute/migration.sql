-- The front desk's default branch. Advisory only: nothing is restricted by it.
ALTER TABLE "User" ADD COLUMN "homeInstituteId" TEXT;

CREATE INDEX "User_homeInstituteId_idx" ON "User"("homeInstituteId");

ALTER TABLE "User" ADD CONSTRAINT "User_homeInstituteId_fkey"
  FOREIGN KEY ("homeInstituteId") REFERENCES "Institute"("id") ON DELETE SET NULL ON UPDATE CASCADE;
