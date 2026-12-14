-- Staff may be allowed to add customer portal users without other supervisor powers.
-- Additive. Existing users stay false. Safe to re-run.
-- Railway boot applies the same column via `prisma db push` and does not run
-- this file.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "canAddPortalUsers" BOOLEAN NOT NULL DEFAULT false;
