import { cache } from "react";
import { getServerSession } from "next-auth";
import { authOptions } from "./auth";
import { prisma } from "./prisma";
import { assertOrganizationWritable } from "./trial-guard";
import {
  customerFacilityIdsFromAssignments,
  type FacilityRef,
} from "./customer-facilities";

export {
  customerFacilitiesEquipmentWhere,
  customerFacilityEquipmentWhere,
} from "./customer-facilities";

export type OrgSession = {
  userId: string;
  organizationId: string;
  role: string;
  username?: string;
  name?: string | null;
  organizationName?: string;
  hospitalId?: string | null;
  facilityIds: string[];
};

/** Require authenticated session with organizationId (tenant scope). */
export async function requireOrgSession(): Promise<OrgSession> {
  const session = await getServerSession(authOptions);
  const user = session?.user;
  if (!user?.id) throw new Error("Unauthorized");
  const organizationId = user.organizationId;
  if (!organizationId) throw new Error("No organization on session");
  return {
    userId: user.id,
    organizationId,
    role: user.role ?? "TECH",
    username: user.username,
    name: user.name,
    organizationName: user.organizationName,
    hospitalId: user.hospitalId ?? null,
    facilityIds: user.facilityIds ?? [],
  };
}

/** Staff (supervisor / tech) only — customers cannot use staff routes. */
export async function requireStaffSession(): Promise<OrgSession> {
  const session = await requireOrgSession();
  if (session.role === "CUSTOMER") {
    throw new Error("Customers cannot access staff actions");
  }
  return session;
}

/** Staff session that may change data. Expired unpaid trials throw. */
export async function requireWritableStaffSession(): Promise<OrgSession> {
  const session = await requireStaffSession();
  await assertOrganizationWritable(session.organizationId);
  return session;
}

export type CustomerPortalSession = OrgSession & {
  hospitalId: string;
  facilityIds: string[];
};

/** Customer session that may change data. Expired unpaid trials throw. */
export async function requireWritableCustomerSession(): Promise<CustomerPortalSession> {
  const session = await requireCustomerSession();
  await assertOrganizationWritable(session.organizationId);
  return session;
}

/** Customer portal session — must have at least one facility. */
export async function requireCustomerSession(): Promise<CustomerPortalSession> {
  const session = await requireOrgSession();
  if (session.role !== "CUSTOMER") {
    throw new Error("Customer portal access only");
  }
  const facilityIds = customerFacilityIdsFromAssignments(
    session.role,
    session.facilityIds,
    session.hospitalId
  );
  if (facilityIds.length === 0) {
    throw new Error("Customer account is not linked to a facility");
  }
  return { ...session, hospitalId: facilityIds[0], facilityIds };
}

export function isCustomer(role?: string | null): boolean {
  return role === "CUSTOMER";
}

/** Soft slug from org name for URLs / uniqueness. */
export function slugifyOrgName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "org";
}

export type CustomerFacility = FacilityRef & { name: string };

/** Resolve customer's hospital (id + MediMizer facility code). */
export async function resolveCustomerFacility(
  organizationId: string,
  hospitalId: string
): Promise<CustomerFacility | null> {
  const hospitals = await resolveCustomerFacilities(organizationId, [hospitalId]);
  return hospitals[0] ?? null;
}

/** Assigned facilities in this organization only, ordered by name. */
export async function resolveCustomerFacilities(
  organizationId: string,
  facilityIds: string[]
): Promise<CustomerFacility[]> {
  if (facilityIds.length === 0) return [];
  return prisma.hospital.findMany({
    where: { organizationId, id: { in: facilityIds } },
    select: { id: true, hospId: true, name: true },
    orderBy: { name: "asc" },
  });
}

/** Session plus the hospitals this customer is allowed to see. Deduped per request. */
export const loadCustomerPortal = cache(async () => {
  const session = await requireCustomerSession();
  const facilities = await resolveCustomerFacilities(
    session.organizationId,
    session.facilityIds
  );
  return { ...session, facilities };
});
