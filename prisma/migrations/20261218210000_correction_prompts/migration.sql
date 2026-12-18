-- Manager-initiated, non-binding correction prompts (#93).
-- Enum literals are added first; the new/replaced CHECK constraints compare
-- against ::text so they never depend on the freshly added enum values inside
-- this same transaction (PostgreSQL forbids that).
ALTER TYPE "RequestType" ADD VALUE IF NOT EXISTS 'CorrectionPrompt';
ALTER TYPE "WorkflowState" ADD VALUE IF NOT EXISTS 'PendingEmployee';
ALTER TYPE "WorkflowState" ADD VALUE IF NOT EXISTS 'Answered';
ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'Answered';
ALTER TYPE "RequestEventKind" ADD VALUE IF NOT EXISTS 'CorrectionRequested';
ALTER TYPE "RequestEventKind" ADD VALUE IF NOT EXISTS 'CorrectionAnswered';

ALTER TABLE "Request"
  ADD COLUMN "suggestedFrom" TIMESTAMP(3),
  ADD COLUMN "suggestedTo" TIMESTAMP(3),
  ADD COLUMN "correctionPromptId" UUID;

-- A prompt response links to its parent prompt. At most one response per
-- prompt (UNIQUE); deleting a prompt that still has a response is restricted.
ALTER TABLE "Request" ADD CONSTRAINT "Request_correctionPromptId_fkey"
  FOREIGN KEY ("correctionPromptId") REFERENCES "Request"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Request_correctionPromptId_key" ON "Request"("correctionPromptId");

CREATE INDEX "Request_targetTimeEntryId_expectedTargetRevision_idx"
  ON "Request"("targetTimeEntryId", "expectedTargetRevision");

-- Preserve target-less requests, including historical missing-booking
-- adjustments. A prompt must always identify a specific booking revision.
ALTER TABLE "Request" DROP CONSTRAINT "Request_correction_target_complete";
ALTER TABLE "Request" ADD CONSTRAINT "Request_correction_target_complete"
  CHECK (
    (
      "type"::text <> 'CorrectionPrompt'
      AND "targetTimeEntryId" IS NULL AND "expectedTargetRevision" IS NULL
      AND "targetTimeEntryBefore" IS NULL
    )
    OR (
      "type"::text IN ('TimeAdjustment', 'CorrectionPrompt')
      AND "targetTimeEntryId" IS NOT NULL
      AND "expectedTargetRevision" IS NOT NULL AND "expectedTargetRevision" >= 0
      AND "targetTimeEntryBefore" IS NOT NULL
    )
  );

-- Only prompts may contain a suggestion or enter the two new states.
ALTER TABLE "Request" ADD CONSTRAINT "Request_correction_prompt_suggestion"
  CHECK (
    ("suggestedFrom" IS NULL AND "suggestedTo" IS NULL)
    OR ("type"::text = 'CorrectionPrompt'
      AND "suggestedFrom" IS NOT NULL AND "suggestedTo" IS NOT NULL
      AND "suggestedTo" > "suggestedFrom")
  );

ALTER TABLE "Request" ADD CONSTRAINT "Request_correction_prompt_state"
  CHECK (
    CASE WHEN "type"::text = 'CorrectionPrompt' THEN
      "reason" IS NOT NULL AND "reason" ~ '[^[:space:]]' AND length("reason") <= 2000
      AND "from" < "to" AND NOT "requiresApproval"
      AND "currentApproverId" IS NULL AND "substituteId" IS NULL AND "approverId" IS NULL
      AND ("workflowState"::text, "status"::text) IN (
        ('PendingEmployee', 'Submitted'), ('Answered', 'Answered'), ('Cancelled', 'Cancelled')
      )
    ELSE
      "workflowState"::text NOT IN ('PendingEmployee', 'Answered') AND "status"::text <> 'Answered'
    END
  );

-- Responses must be targeted adjustments. Owner, target revision and the
-- parent state are rechecked under the employee lock in the same transaction.
ALTER TABLE "Request" ADD CONSTRAINT "Request_correction_prompt_response"
  CHECK ("correctionPromptId" IS NULL OR (
    "type"::text = 'TimeAdjustment' AND "targetTimeEntryId" IS NOT NULL
    AND "correctionPromptId" <> "id"
  ));
