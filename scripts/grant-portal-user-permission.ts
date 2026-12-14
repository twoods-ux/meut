/**
 * Grant canAddPortalUsers for staff usernames. Does not read or write passwords.
 *
 * Dry run (default — prints the plan, changes nothing):
 *   npx tsx scripts/grant-portal-user-permission.ts rb
 *   MEUT_GRANT_PORTAL_USERS=rb npx tsx scripts/grant-portal-user-permission.ts
 *
 * Apply:
 *   npx tsx scripts/grant-portal-user-permission.ts rb --apply
 *   MEUT_GRANT_PORTAL_USERS=rb npx tsx scripts/grant-portal-user-permission.ts --apply
 *
 * Boot runs the apply form when MEUT_GRANT_PORTAL_USERS is set. Unset, it does
 * not run this script. Safe to run again: a user who already has the flag is left
 * as-is. Customer accounts are skipped.
 */
import { PrismaClient } from "@prisma/client";
import {
  parseGrantUsernames,
  planPortalUserGrant,
  type PortalGrantPlan,
} from "../src/lib/portal-user-grant";

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/postgres(?:ql)?:\/\/\S+/gi, "postgresql://***");
}

function usernamesFromArgs(argv: string[]): string[] {
  const fromArgs = argv.filter((arg) => arg !== "--apply");
  const fromEnv = parseGrantUsernames(process.env.MEUT_GRANT_PORTAL_USERS);
  const out: string[] = [];
  for (const raw of [...fromArgs, ...fromEnv]) {
    const username = raw.trim().toLowerCase();
    if (!username || out.includes(username)) continue;
    out.push(username);
  }
  return out;
}

function logPlan(plan: PortalGrantPlan, apply: boolean): void {
  if (plan.action === "missing") {
    console.log(`[portal-users] ${plan.username}: user not found`);
    return;
  }
  if (plan.action === "not-staff") {
    console.log(
      `[portal-users] ${plan.username}: skipped, role ${plan.role} cannot receive this permission`
    );
    return;
  }
  if (plan.action === "already") {
    console.log(
      `[portal-users] ${plan.username} (${plan.role}): already canAddPortalUsers=true`
    );
    return;
  }
  console.log(
    `[portal-users] ${plan.username} (${plan.role}): ${
      apply ? "set" : "would set"
    } canAddPortalUsers=true`
  );
}

async function main() {
  const apply = process.argv.includes("--apply");
  const usernames = usernamesFromArgs(process.argv.slice(2));
  if (usernames.length === 0) {
    console.log(
      "[portal-users] no usernames. Pass a username or set MEUT_GRANT_PORTAL_USERS. Nothing was changed."
    );
    return;
  }

  console.log(
    `[portal-users] mode=${apply ? "APPLY" : "DRY-RUN"} usernames=${usernames.join(",")}`
  );

  const prisma = new PrismaClient();
  let failed = 0;
  try {
    for (const username of usernames) {
      const select = {
        id: true,
        username: true,
        role: true,
        canAddPortalUsers: true,
      } as const;
      const exact = await prisma.user.findUnique({
        where: { username },
        select,
      });
      const user =
        exact ??
        (await prisma.user.findFirst({
          where: { username: { equals: username, mode: "insensitive" } },
          select,
        }));
      const plan = planPortalUserGrant(user, user?.username ?? username);
      logPlan(plan, apply);
      if (plan.action === "missing" || plan.action === "not-staff") {
        failed += 1;
        continue;
      }
      if (plan.action === "set" && apply && user) {
        await prisma.user.update({
          where: { id: user.id },
          data: { canAddPortalUsers: true },
        });
      }
    }
  } finally {
    await prisma.$disconnect();
  }

  if (!apply) {
    console.log("[portal-users] dry run complete. Nothing was changed.");
  } else {
    console.log("[portal-users] apply complete.");
  }
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("[portal-users] failed:", safeError(error));
  process.exit(1);
});
