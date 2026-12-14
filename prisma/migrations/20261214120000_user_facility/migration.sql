-- Customer portal users can be assigned more than one facility.
-- Additive: new UserFacility join table. User.hospitalId stays as a fallback.
-- Backfill copies every existing CUSTOMER user's hospitalId so current logins
-- keep the same facility after the join table becomes the source of truth.
-- Safe to re-run. Railway boot applies the table via `prisma db push` and does
-- not run this file; the INSERT is idempotent when you apply the migration.

CREATE TABLE IF NOT EXISTS "UserFacility" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "hospitalId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserFacility_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserFacility_userId_hospitalId_key" ON "UserFacility"("userId", "hospitalId");
CREATE INDEX IF NOT EXISTS "UserFacility_organizationId_idx" ON "UserFacility"("organizationId");
CREATE INDEX IF NOT EXISTS "UserFacility_userId_idx" ON "UserFacility"("userId");
CREATE INDEX IF NOT EXISTS "UserFacility_hospitalId_idx" ON "UserFacility"("hospitalId");

DO $$ BEGIN
  ALTER TABLE "UserFacility" ADD CONSTRAINT "UserFacility_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "UserFacility" ADD CONSTRAINT "UserFacility_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "UserFacility" ADD CONSTRAINT "UserFacility_hospitalId_fkey" FOREIGN KEY ("hospitalId") REFERENCES "Hospital"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- One row per current customer facility. Skip hospitals that are gone or in
-- another organization. md5 id is stable so a second run hits the unique key.
INSERT INTO "UserFacility" ("id", "organizationId", "userId", "hospitalId", "createdAt")
SELECT
  md5(u."id" || ':' || u."hospitalId"),
  u."organizationId",
  u."id",
  u."hospitalId",
  CURRENT_TIMESTAMP
FROM "User" u
INNER JOIN "Hospital" h
  ON h."id" = u."hospitalId"
 AND h."organizationId" = u."organizationId"
WHERE u."role" = 'CUSTOMER'
  AND u."hospitalId" IS NOT NULL
ON CONFLICT ("userId", "hospitalId") DO NOTHING;
