ALTER TABLE "InstallationSettings" ADD COLUMN "quantityCaptureEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Activity" ADD COLUMN "quantityUnit" VARCHAR(32);
ALTER TABLE "TimeEntry"
    ADD COLUMN "quantity" INTEGER,
    ADD COLUMN "quantityUnit" VARCHAR(32),
    ADD CONSTRAINT "TimeEntry_quantity_segment" CHECK (
      ("quantity" IS NULL AND "quantityUnit" IS NULL) OR
      ("quantity" IS NOT NULL AND "quantity" > 0 AND
       "quantityUnit" IS NOT NULL AND length(btrim("quantityUnit")) > 0 AND
       "activityId" IS NOT NULL AND "projectId" IS NOT NULL AND "clockOut" IS NOT NULL)
    );
