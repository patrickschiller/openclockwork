-- Only the maintenance owner can update this row. No raw secrets in the database.
ALTER TABLE "SecurityPolicy" ADD COLUMN "keyChecks" TEXT;
