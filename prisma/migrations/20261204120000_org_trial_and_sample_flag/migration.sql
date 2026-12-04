-- Self-serve 14-day trial + sample-data flags.
-- Additive only. Existing organizations keep trialStatus NULL, so they are
-- not trials (including slug meut-demo and any CREATOR or paid org).
-- Existing rows get isSample = false and are never treated as seeded data.
-- Safe to re-run. Railway boot applies the same columns via `prisma db push`.

ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "trialStatus" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "trialStartedAt" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "trialReminder10SentAt" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "trialReminder13SentAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Organization_trialStatus_idx" ON "Organization"("trialStatus");

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isSample" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Hospital" ADD COLUMN IF NOT EXISTS "isSample" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Department" ADD COLUMN IF NOT EXISTS "isSample" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Equipment" ADD COLUMN IF NOT EXISTS "isSample" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WorkOrder" ADD COLUMN IF NOT EXISTS "isSample" BOOLEAN NOT NULL DEFAULT false;
