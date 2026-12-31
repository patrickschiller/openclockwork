-- Inclusive installation-local calendar day, independent of employment dates.
ALTER TABLE "InstallationSettings" ADD COLUMN "trackingStartDate" DATE;
