-- A PIN activity selection uses the same one-use challenge even without a booking.
ALTER TABLE "TerminalChallengeRedemption"
  ALTER COLUMN "timeEntryId" DROP NOT NULL,
  DROP CONSTRAINT "TerminalChallengeRedemption_action_chk",
  ADD CONSTRAINT "TerminalChallengeRedemption_action_chk" CHECK (
    "action" = 'activity'
    OR ("action" IN ('clock-in', 'clock-out', 'pause-start', 'pause-end') AND "timeEntryId" IS NOT NULL)
  );

-- Keep the original physical receipt invariant; an activity choice is not a receipt.
ALTER TABLE "TerminalBookingGrant"
  DROP CONSTRAINT "TerminalBookingGrant_consumption_chk",
  ADD CONSTRAINT "TerminalBookingGrant_consumption_chk" CHECK (
    ("consumedAt" IS NULL AND "action" IS NULL AND "timeEntryId" IS NULL AND "bookedAt" IS NULL)
    OR ("consumedAt" IS NOT NULL AND "action" IS NOT NULL AND (
      ("action" IN ('clock-in', 'clock-out', 'pause-start', 'pause-end') AND "timeEntryId" IS NOT NULL AND "bookedAt" IS NOT NULL)
      OR ("action" = 'activity' AND "bookedAt" IS NULL)
    ))
  );
