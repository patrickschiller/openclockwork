-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "mfaConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "recoveryRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "recoveryVerifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AuthSession" ADD COLUMN     "factorVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "initialKeyId" VARCHAR(40) NOT NULL DEFAULT '1',
ADD COLUMN     "transport" VARCHAR(12) NOT NULL DEFAULT 'bearer';

-- AlterTable
ALTER TABLE "TerminalDevice" ADD COLUMN     "cookieOnly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pendingExpiresAt" TIMESTAMP(3),
ADD COLUMN     "pendingTokenHash" CHAR(64);

-- AlterTable
ALTER TABLE "TerminalChallenge" ADD COLUMN     "qrKeyId" VARCHAR(40) NOT NULL DEFAULT '1';

-- AlterTable
ALTER TABLE "RequestAttachment" ADD COLUMN     "kekVersion" VARCHAR(40),
ADD COLUMN     "storageFormat" VARCHAR(40) NOT NULL DEFAULT 'plain-v1',
ADD COLUMN     "wrappedKey" BYTEA;

-- CreateTable
CREATE TABLE "SecurityPolicy" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "installationId" UUID NOT NULL DEFAULT gen_random_uuid(),
    "browserOrigin" TEXT,
    "strongPasswords" BOOLEAN NOT NULL DEFAULT false,
    "adminMfa" BOOLEAN NOT NULL DEFAULT false,
    "encryptFiles" BOOLEAN NOT NULL DEFAULT false,
    "restrictedRole" BOOLEAN NOT NULL DEFAULT false,
    "keyManifest" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SecurityPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebPasskey" (
    "id" TEXT NOT NULL,
    "employeeId" UUID NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "counter" BIGINT NOT NULL,
    "rpId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "WebPasskey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactorTransaction" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "purpose" VARCHAR(32) NOT NULL,
    "challenge" TEXT NOT NULL,
    "binding" CHAR(64) NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FactorTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebRecoveryCode" (
    "hash" CHAR(64) NOT NULL,
    "employeeId" UUID NOT NULL,
    "emergency" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebRecoveryCode_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "AccountSecurityEvent" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountSecurityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttachmentTransition" (
    "id" UUID NOT NULL,
    "attachmentId" UUID NOT NULL,
    "oldStorageKey" TEXT NOT NULL,
    "newStorageKey" TEXT NOT NULL,
    "switched" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttachmentTransition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SecurityPolicy_installationId_key" ON "SecurityPolicy"("installationId");

-- CreateIndex
CREATE INDEX "WebPasskey_employeeId_idx" ON "WebPasskey"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "FactorTransaction_challenge_key" ON "FactorTransaction"("challenge");

-- CreateIndex
CREATE INDEX "FactorTransaction_expiresAt_idx" ON "FactorTransaction"("expiresAt");

-- CreateIndex
CREATE INDEX "FactorTransaction_employeeId_idx" ON "FactorTransaction"("employeeId");

-- CreateIndex
CREATE INDEX "WebRecoveryCode_employeeId_idx" ON "WebRecoveryCode"("employeeId");

-- CreateIndex
CREATE INDEX "AccountSecurityEvent_employeeId_occurredAt_idx" ON "AccountSecurityEvent"("employeeId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "AttachmentTransition_newStorageKey_key" ON "AttachmentTransition"("newStorageKey");

-- CreateIndex
CREATE INDEX "AttachmentTransition_attachmentId_idx" ON "AttachmentTransition"("attachmentId");

-- CreateIndex
CREATE UNIQUE INDEX "TerminalDevice_pendingTokenHash_key" ON "TerminalDevice"("pendingTokenHash");

-- AddForeignKey
ALTER TABLE "WebPasskey" ADD CONSTRAINT "WebPasskey_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FactorTransaction" ADD CONSTRAINT "FactorTransaction_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebRecoveryCode" ADD CONSTRAINT "WebRecoveryCode_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Installation identity is public context, never a secret or a key.
ALTER TABLE "SecurityPolicy" ADD CONSTRAINT "SecurityPolicy_singleton" CHECK ("id" = 1);
INSERT INTO "SecurityPolicy" ("id") VALUES (1);
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_transport" CHECK ("transport" IN ('bearer','browser'));
ALTER TABLE "RequestAttachment" ADD CONSTRAINT "RequestAttachment_envelope" CHECK (
  ("storageFormat" = 'plain-v1' AND "wrappedKey" IS NULL AND "kekVersion" IS NULL) OR
  ("storageFormat" = 'aes256gcm-kw-v1' AND "wrappedKey" IS NOT NULL AND octet_length("wrappedKey") = 40 AND "kekVersion" IS NOT NULL)
);
