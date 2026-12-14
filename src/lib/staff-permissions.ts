/**
 * Staff permission checks. The portal-user flag is the only non-supervisor
 * exception. Every other check ignores the flag.
 *
 * Callers that enforce these must load `role` and `canAddPortalUsers` from
 * the database for the current request. The JWT session also refreshes both
 * on each read, so a password change or a new login is not required.
 */

export type StaffActor = {
  role?: string | null;
  canAddPortalUsers?: boolean | null;
};

export const ADD_PORTAL_USER_DENIED =
  "Only supervisors can add customer portal users";

/** New portal accounts are customers and never receive this flag. */
export const NEW_CUSTOMER_PORTAL_USER = {
  role: "CUSTOMER" as const,
  canAddPortalUsers: false,
};

export function isSupervisor(actor: StaffActor): boolean {
  return actor.role === "SUPERVISOR";
}

/** Roles that may hold the flag. Customers never can. */
export function roleCanHoldPortalUserFlag(
  role: string | null | undefined
): boolean {
  return role === "TECH" || role === "SUPERVISOR" || role === "CREATOR";
}

/**
 * Supervisors always may. A TECH or CREATOR may only when the flag is true.
 * CUSTOMER is refused even if the flag was set.
 */
export function mayAddCustomerPortalUsers(actor: StaffActor): boolean {
  if (isSupervisor(actor)) return true;
  if (actor.role !== "TECH" && actor.role !== "CREATOR") return false;
  return actor.canAddPortalUsers === true;
}

export function mayAddStaffUsers(actor: StaffActor): boolean {
  return isSupervisor(actor);
}

export function mayEditUsers(actor: StaffActor): boolean {
  return isSupervisor(actor);
}

/** Active checkbox, password reset, and the portal-user flag. */
export function mayChangeUserAccess(actor: StaffActor): boolean {
  return isSupervisor(actor);
}

export function mayResetPasswords(actor: StaffActor): boolean {
  return mayChangeUserAccess(actor);
}

export function mayEditCustomerFacilities(actor: StaffActor): boolean {
  return isSupervisor(actor);
}

export function mayManageBilling(actor: StaffActor): boolean {
  return isSupervisor(actor);
}

export function mayChangePlan(actor: StaffActor): boolean {
  return isSupervisor(actor);
}

export function maySetPortalUserFlag(actor: StaffActor): boolean {
  return isSupervisor(actor);
}

export function mayReopenWorkOrders(actor: StaffActor): boolean {
  return isSupervisor(actor);
}

export function mayClearSampleData(actor: StaffActor): boolean {
  return isSupervisor(actor);
}

/**
 * Value to write for canAddPortalUsers, or undefined to leave the column alone.
 * `included` must be the hidden field from the access form so an older form
 * that does not show the checkbox cannot clear the flag.
 */
export function portalFlagUpdate(
  targetRole: string | null | undefined,
  included: FormDataEntryValue | null,
  raw: FormDataEntryValue | null
): boolean | undefined {
  if (!roleCanHoldPortalUserFlag(targetRole)) return undefined;
  if (included !== "1" && included !== "true") return undefined;
  return raw === "on" || raw === "true";
}
