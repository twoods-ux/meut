/**
 * One-time account lockdown for production. Safe by default: DRY RUN only.
 *
 *   MEUT_RUN_LOCKDOWN=dry    npx tsx scripts/lockdown-accounts.ts   # report only
 *   MEUT_RUN_LOCKDOWN=apply  npx tsx scripts/lockdown-accounts.ts   # make the changes
 *
 * What it does (apply mode):
 *  1. Deactivates well-known demo/test usernames in every org (see DEMO_USERNAMES).
 *  2. Deactivates the demo "acme-clinical" organization (blocks all of its logins).
 *  3. For every other user (never `tw`) whose password still matches a published
 *     default, replaces it with a random unknown password. The person cannot sign in
 *     until a supervisor sets a new one in Technicians / Users.
 *  4. If MEUT_NEW_TW_PASSWORD is set (14+ chars), sets the `tw` password to it.
 *     Remove that variable from Railway right after the run.
 *
 * It prints usernames, orgs, roles and counts only. It never prints passwords or hashes.
 * Every step is idempotent.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";

const prisma = new PrismaClient();

const DEMO_USERNAMES = ["supervisor", "tech", "alex", "customer", "acme_admin"];
const DEMO_ORG_SLUGS = ["acme-clinical"];
const PUBLISHED_DEFAULT_PASSWORDS = ["password", "ChangeMe1!"];
const PROTECTED_USERNAMES = new Set(["tw"]);

async function main() {
  const mode = (process.env.MEUT_RUN_LOCKDOWN || "dry").toLowerCase();
  const apply = mode === "apply";
  console.log(`[lockdown] mode=${apply ? "APPLY" : "DRY-RUN"}`);

  const orgs = await prisma.organization.findMany({
    select: { id: true, slug: true, name: true, tier: true, active: true },
    orderBy: { createdAt: "asc" },
  });
  const users = await prisma.user.findMany({
    select: {
      id: true,
      username: true,
      role: true,
      active: true,
      passwordHash: true,
      organization: { select: { slug: true } },
    },
    orderBy: [{ organizationId: "asc" }, { username: "asc" }],
  });

  console.log(`[lockdown] organizations (${orgs.length}):`);
  for (const o of orgs) {
    const n = users.filter((u) => u.organization.slug === o.slug);
    console.log(
      `  - ${o.slug} | tier=${o.tier} | active=${o.active} | users=${n.length} (active ${n.filter((u) => u.active).length})`
    );
  }

  const toDeactivate: string[] = [];
  const toRandomize: string[] = [];
  console.log("[lockdown] users:");
  for (const u of users) {
    let defaultPw = false;
    for (const pw of PUBLISHED_DEFAULT_PASSWORDS) {
      if (await bcrypt.compare(pw, u.passwordHash)) {
        defaultPw = true;
        break;
      }
    }
    const isDemoName = DEMO_USERNAMES.includes(u.username.toLowerCase());
    const protectedUser = PROTECTED_USERNAMES.has(u.username.toLowerCase());
    const flags = [
      isDemoName ? "DEMO-NAME" : "",
      defaultPw ? "DEFAULT-PASSWORD" : "",
      protectedUser ? "PROTECTED(tw)" : "",
    ]
      .filter(Boolean)
      .join(",");
    console.log(
      `  - ${u.organization.slug}/${u.username} | role=${u.role} | active=${u.active}${flags ? " | " + flags : ""}`
    );
    if (isDemoName && u.active && !protectedUser) toDeactivate.push(u.id);
    if (defaultPw && !protectedUser && !isDemoName) toRandomize.push(u.id);
  }

  const orgsToDeactivate = orgs.filter(
    (o) => DEMO_ORG_SLUGS.includes(o.slug) && o.active
  );
  console.log(
    `[lockdown] plan: deactivate ${toDeactivate.length} demo user(s); deactivate ${orgsToDeactivate.length} demo org(s); randomize ${toRandomize.length} default-password user(s)`
  );

  const newTw = process.env.MEUT_NEW_TW_PASSWORD;
  if (newTw) {
    console.log(
      `[lockdown] plan: set new tw password (${newTw.length >= 14 ? "length OK" : "TOO SHORT, will be skipped"})`
    );
  }

  if (!apply) {
    console.log("[lockdown] dry run complete. Nothing was changed.");
    return;
  }

  if (toDeactivate.length) {
    await prisma.user.updateMany({
      where: { id: { in: toDeactivate } },
      data: { active: false },
    });
  }
  for (const o of orgsToDeactivate) {
    await prisma.organization.update({
      where: { id: o.id },
      data: { active: false },
    });
  }
  for (const id of toRandomize) {
    await prisma.user.update({
      where: { id },
      data: {
        passwordHash: await bcrypt.hash(randomBytes(32).toString("hex"), 10),
      },
    });
  }
  if (newTw) {
    if (newTw.length < 14) {
      console.log("[lockdown] MEUT_NEW_TW_PASSWORD shorter than 14 characters: skipped");
    } else {
      const tw = await prisma.user.findUnique({ where: { username: "tw" } });
      if (!tw) {
        console.log("[lockdown] user tw not found: password not changed");
      } else {
        await prisma.user.update({
          where: { id: tw.id },
          data: { passwordHash: await bcrypt.hash(newTw, 10), active: true },
        });
        console.log("[lockdown] tw password updated");
      }
    }
  }
  console.log("[lockdown] apply complete.");
}

main()
  .catch((e) => {
    console.error("[lockdown] failed:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
