ALTER TABLE "Employee"
    ADD COLUMN "terminalExactStart" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "terminalScheduledStart" VARCHAR(5),
    ADD CONSTRAINT "Employee_terminalScheduledStart_check"
        CHECK ("terminalScheduledStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

ALTER TABLE "WorkSchedule" ADD COLUMN "terminalRules" JSONB;
ALTER TABLE "TimeEntry" ADD COLUMN "terminalCapture" JSONB;

ALTER TABLE "TerminalChallengeRedemption"
    DROP CONSTRAINT "TerminalChallengeRedemption_action_chk",
    ALTER COLUMN "action" TYPE VARCHAR(16),
    ADD CONSTRAINT "TerminalChallengeRedemption_action_chk"
        CHECK ("action" IN ('clock-in', 'clock-out', 'pause-start', 'pause-end'));
ALTER TABLE "TerminalAuditEvent" ALTER COLUMN "action" TYPE VARCHAR(16);
ALTER TABLE "TerminalBookingGrant"
    DROP CONSTRAINT "TerminalBookingGrant_consumption_chk",
    ALTER COLUMN "action" TYPE VARCHAR(16),
    ADD COLUMN "pauseEntryId" UUID,
    ADD COLUMN "pauseRevision" INTEGER,
    ADD CONSTRAINT "TerminalBookingGrant_consumption_chk" CHECK (
        ("consumedAt" IS NULL AND "action" IS NULL AND "timeEntryId" IS NULL AND "bookedAt" IS NULL)
        OR ("consumedAt" IS NOT NULL AND "action" IN ('clock-in', 'clock-out', 'pause-start', 'pause-end')
            AND "timeEntryId" IS NOT NULL AND "bookedAt" IS NOT NULL)
    );
