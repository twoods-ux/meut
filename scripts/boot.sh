#!/bin/sh
set -e
echo "[boot] prisma db push"
npx prisma db push
echo "[boot] check seed"
npx tsx <<'TS'
import { PrismaClient } from "@prisma/client";
import { spawnSync } from "child_process";
const p = new PrismaClient();
const n = await p.organization.count();
await p.$disconnect();
if (n === 0 && process.env.MEUT_CREATOR_PASSWORD && process.env.MEUT_SEED_PASSWORD) {
  console.log("[boot] seeding");
  const r = spawnSync("npx", ["tsx", "prisma/seed.ts"], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}
console.log("[boot] skip seed, orgs=", n);
TS
if [ -n "$MEUT_RUN_LOCKDOWN" ]; then
  echo "[boot] account lockdown ($MEUT_RUN_LOCKDOWN)"
  npx tsx scripts/lockdown-accounts.ts || echo "[boot] lockdown script failed (app will still start)"
fi
if [ -n "$MEUT_GRANT_PORTAL_USERS" ]; then
  echo "[boot] grant portal-user permission ($MEUT_GRANT_PORTAL_USERS)"
  npx tsx scripts/grant-portal-user-permission.ts --apply || echo "[boot] portal-user grant failed (app will still start)"
fi
echo "[boot] pm procedure library (idempotent)"
npx tsx scripts/seed-pm-procedures.ts
echo "[boot] starting next"
exec npx next start -H 0.0.0.0 -p ${PORT:-3000}
