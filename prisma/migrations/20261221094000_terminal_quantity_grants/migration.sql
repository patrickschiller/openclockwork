-- Optional one-use continuation for an already committed activity change / clock-out.
-- No foreign keys: as with the receipt, these values are ephemeral snapshots.
ALTER TABLE "TerminalBookingGrant"
    ADD COLUMN "quantityTokenHash" CHAR(64),
    ADD COLUMN "quantityEntryId" UUID,
    ADD COLUMN "quantityRevision" INTEGER,
    ADD COLUMN "quantityActivityId" UUID,
    ADD COLUMN "quantityUnit" VARCHAR(32),
    ADD CONSTRAINT "TerminalBookingGrant_quantity_chk" CHECK (
      ("quantityTokenHash" IS NULL AND "quantityEntryId" IS NULL AND
       "quantityRevision" IS NULL AND "quantityActivityId" IS NULL AND "quantityUnit" IS NULL)
      OR
      ("quantityTokenHash" IS NOT NULL AND "quantityEntryId" IS NOT NULL AND
       "quantityRevision" IS NOT NULL AND "quantityActivityId" IS NOT NULL AND
       "quantityUnit" IS NOT NULL AND "consumedAt" IS NOT NULL AND
       "action" IS NOT NULL AND "action" IN ('activity', 'clock-out'))
    );
CREATE UNIQUE INDEX "TerminalBookingGrant_quantityTokenHash_key"
    ON "TerminalBookingGrant"("quantityTokenHash");
