CREATE TABLE "ShiftPlan" (
  "id" UUID PRIMARY KEY,
  "weekStart" DATE NOT NULL UNIQUE CHECK (EXTRACT(ISODOW FROM "weekStart") = 1),
  "name" VARCHAR(100) NOT NULL,
  "status" VARCHAR(12) NOT NULL CHECK ("status" IN ('Draft','Active','Revoked')),
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "rows" JSONB NOT NULL
);
CREATE TABLE "ShiftPlanAssignment" (
  "id" UUID PRIMARY KEY,
  "planId" UUID NOT NULL REFERENCES "ShiftPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "employeeId" UUID NOT NULL REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "workScheduleId" UUID REFERENCES "WorkSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "validFrom" DATE NOT NULL,
  "validUntil" DATE NOT NULL,
  "snapshot" JSONB NOT NULL,
  CONSTRAINT "ShiftPlanAssignment_range" CHECK ("validFrom" <= "validUntil" AND "validUntil" - "validFrom" <= 6)
);
CREATE UNIQUE INDEX "ShiftPlanAssignment_employeeId_validFrom_key" ON "ShiftPlanAssignment"("employeeId","validFrom");
CREATE INDEX "ShiftPlanAssignment_planId_validFrom_idx" ON "ShiftPlanAssignment"("planId","validFrom");
CREATE INDEX "ShiftPlanAssignment_workScheduleId_idx" ON "ShiftPlanAssignment"("workScheduleId");
CREATE TABLE "ShiftPlanEvent" (
  "id" UUID PRIMARY KEY,
  "planId" UUID NOT NULL REFERENCES "ShiftPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorId" UUID NOT NULL REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "revision" INTEGER NOT NULL,
  "action" VARCHAR(24) NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveOn" DATE,
  "details" JSONB NOT NULL
);
CREATE UNIQUE INDEX "ShiftPlanEvent_planId_revision_key" ON "ShiftPlanEvent"("planId","revision");
