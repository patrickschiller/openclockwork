ALTER TABLE "WorkSchedule"
  ADD COLUMN "scheduledWorkday" JSONB,
  ADD CONSTRAINT "WorkSchedule_one_time_assessment_mode"
    CHECK ("scheduledWorkday" IS NULL OR "terminalRules" IS NULL);

CREATE TABLE "ScheduledWorkdayPolicyVersion" (
  "employeeId" UUID NOT NULL,
  "effectiveOn" DATE NOT NULL,
  "rule" JSONB,
  "previousTerminalRules" JSONB,
  CONSTRAINT "ScheduledWorkdayPolicyVersion_pkey"
    PRIMARY KEY ("employeeId", "effectiveOn"),
  CONSTRAINT "ScheduledWorkdayPolicyVersion_employeeId_fkey"
    FOREIGN KEY ("employeeId") REFERENCES "Employee"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
