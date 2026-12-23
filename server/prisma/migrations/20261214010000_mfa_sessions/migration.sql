CREATE TABLE "MfaSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "authTime" TIMESTAMPTZ(6) NOT NULL,
    "lastActivityAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "revokedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MfaSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MfaSession_userId_authTime_key"
    ON "MfaSession"("userId", "authTime");

CREATE INDEX "MfaSession_userId_expiresAt_revokedAt_idx"
    ON "MfaSession"("userId", "expiresAt", "revokedAt");

ALTER TABLE "MfaSession"
    ADD CONSTRAINT "MfaSession_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
