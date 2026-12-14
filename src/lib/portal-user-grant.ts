/**
 * Plan for granting canAddPortalUsers. The script applies the plan.
 * Nothing here reads or writes a password.
 */

import { roleCanHoldPortalUserFlag } from "./staff-permissions";

export type PortalGrantAction = "missing" | "not-staff" | "already" | "set";

export type PortalGrantPlan = {
  username: string;
  action: PortalGrantAction;
  role: string | null;
};

/** Comma or whitespace separated usernames. Lowercased, blanks dropped, order kept. */
export function parseGrantUsernames(raw: string | undefined | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(/[,\s]+/)) {
    const username = part.trim().toLowerCase();
    if (!username || out.includes(username)) continue;
    out.push(username);
  }
  return out;
}

export function planPortalUserGrant(
  user: { role: string; canAddPortalUsers: boolean } | null,
  username: string
): PortalGrantPlan {
  if (!user) return { username, action: "missing", role: null };
  if (!roleCanHoldPortalUserFlag(user.role)) {
    return { username, action: "not-staff", role: user.role };
  }
  if (user.canAddPortalUsers) {
    return { username, action: "already", role: user.role };
  }
  return { username, action: "set", role: user.role };
}
