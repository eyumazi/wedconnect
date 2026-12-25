ALTER TABLE "SecurityAuditEvent"
    ADD COLUMN "actorFingerprint" VARCHAR(64),
    ADD COLUMN "ipFingerprint" VARCHAR(64);

CREATE INDEX "SecurityAuditEvent_eventType_occurredAt_actorFingerprint_idx"
    ON "SecurityAuditEvent"("eventType", "occurredAt", "actorFingerprint");
CREATE INDEX "SecurityAuditEvent_eventType_occurredAt_ipFingerprint_idx"
    ON "SecurityAuditEvent"("eventType", "occurredAt", "ipFingerprint");
