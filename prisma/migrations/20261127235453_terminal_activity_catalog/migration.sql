BEGIN;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN "lastTerminalActivityId" UUID;

-- AlterTable
ALTER TABLE "TimeEntry" ADD COLUMN "activityId" UUID;

-- AlterTable
ALTER TABLE "Terminal" ADD COLUMN "activitySelectionEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Activity" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Activity_projectId_isActive_sortOrder_idx" ON "Activity"("projectId", "isActive", "sortOrder");
CREATE UNIQUE INDEX "Activity_projectId_name_key" ON "Activity"("projectId", "name");
CREATE UNIQUE INDEX "Activity_projectId_id_key" ON "Activity"("projectId", "id");
CREATE INDEX "Employee_lastTerminalActivityId_idx" ON "Employee"("lastTerminalActivityId");
CREATE INDEX "TimeEntry_activityId_idx" ON "TimeEntry"("activityId");

-- AddForeignKey
ALTER TABLE "Activity"
  ADD CONSTRAINT "Activity_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Employee"
  ADD CONSTRAINT "Employee_lastTerminalActivityId_fkey"
  FOREIGN KEY ("lastTerminalActivityId") REFERENCES "Activity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The CHECK closes the nullable composite foreign key's project-less case.
ALTER TABLE "TimeEntry"
  ADD CONSTRAINT "TimeEntry_activity_requires_project_chk"
  CHECK ("activityId" IS NULL OR "projectId" IS NOT NULL),
  ADD CONSTRAINT "TimeEntry_projectId_activityId_fkey"
  FOREIGN KEY ("projectId", "activityId") REFERENCES "Activity"("projectId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
