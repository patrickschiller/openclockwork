-- Server-side refresh-token families make rotation and logout enforceable.
CREATE TABLE "AuthSession" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "refreshTokenHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastRotatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- Login-attempt limits are durable and shared across API processes. The key is a
-- scoped SHA-256 digest; no email address or network address is stored here.
CREATE TABLE "LoginAttemptState" (
    "key" CHAR(64) NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoginAttemptState_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "AuthSession_employeeId_idx" ON "AuthSession"("employeeId");
CREATE INDEX "AuthSession_expiresAt_idx" ON "AuthSession"("expiresAt");
CREATE INDEX "LoginAttemptState_expiresAt_idx" ON "LoginAttemptState"("expiresAt");

ALTER TABLE "AuthSession"
ADD CONSTRAINT "AuthSession_employeeId_fkey"
FOREIGN KEY ("employeeId") REFERENCES "Employee"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
