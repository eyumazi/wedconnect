CREATE TABLE "SecurityAuditEvent" (
    "sequence" BIGSERIAL NOT NULL,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eventType" VARCHAR(80) NOT NULL,
    "severity" VARCHAR(16) NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "configurationFingerprint" VARCHAR(64),
    "nonce" VARCHAR(32) NOT NULL,
    "authTag" VARCHAR(32) NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "previousHash" VARCHAR(64) NOT NULL,
    "integrityHash" VARCHAR(64) NOT NULL,
    CONSTRAINT "SecurityAuditEvent_pkey" PRIMARY KEY ("sequence")
);

CREATE UNIQUE INDEX "SecurityAuditEvent_integrityHash_key"
    ON "SecurityAuditEvent"("integrityHash");
CREATE INDEX "SecurityAuditEvent_eventType_occurredAt_idx"
    ON "SecurityAuditEvent"("eventType", "occurredAt");
CREATE INDEX "SecurityAuditEvent_occurredAt_idx"
    ON "SecurityAuditEvent"("occurredAt");

CREATE TABLE "SecurityAuditCheckpoint" (
    "id" SERIAL NOT NULL,
    "throughSequence" BIGINT NOT NULL,
    "throughHash" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signature" VARCHAR(64) NOT NULL,
    CONSTRAINT "SecurityAuditCheckpoint_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SecurityAuditCheckpoint_throughSequence_key"
    ON "SecurityAuditCheckpoint"("throughSequence");
