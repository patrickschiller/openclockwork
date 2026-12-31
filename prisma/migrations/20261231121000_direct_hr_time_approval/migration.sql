-- No existing manager sign-off or pending stage is reinterpreted.
ALTER TABLE "InstallationSettings" ADD COLUMN "hrDirect" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TimeEntry" ADD COLUMN "hrDirect" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Request" ADD COLUMN "hrDirect" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "direct_only_time_adjustment" CHECK (NOT "hrDirect" OR "type" = 'TimeAdjustment');
ALTER TABLE "RequestEvent" ADD COLUMN "hrDirect" BOOLEAN NOT NULL DEFAULT false;
