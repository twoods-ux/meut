import type { Prisma } from "@prisma/client";

/** Portal lists stay bounded when one login covers several facilities. */
export const PORTAL_PAGE_SIZE = 50;

export type FacilityRef = {
  id: string;
  hospId: string;
  name?: string;
};

/** Drop blanks and duplicates, keeping the first occurrence of each id. */
export function uniqueFacilityIds(
  ids: Array<string | null | undefined>
): string[] {
  const out: string[] = [];
  for (const raw of ids) {
    const id = String(raw ?? "").trim();
    if (!id || out.includes(id)) continue;
    out.push(id);
  }
  return out;
}

/**
 * Facility ids for a login.
 * Join rows win. User.hospitalId is used only when a customer has no links yet
 * (pre-backfill, or a database that has not run the UserFacility insert).
 */
export function customerFacilityIdsFromAssignments(
  role: string | null | undefined,
  linkHospitalIds: Array<string | null | undefined>,
  fallbackHospitalId: string | null | undefined
): string[] {
  if (role !== "CUSTOMER") return [];
  const links = uniqueFacilityIds(linkHospitalIds);
  if (links.length > 0) return links;
  return uniqueFacilityIds([fallbackHospitalId]);
}

/** Role changes clear links for staff and keep a single hospitalId fallback. */
export function facilityLinksForRole(
  role: string,
  facilityIds: Array<string | null | undefined>
): { hospitalId: string | null; facilityIds: string[] } {
  if (role !== "CUSTOMER") return { hospitalId: null, facilityIds: [] };
  const ids = uniqueFacilityIds(facilityIds);
  return { hospitalId: ids[0] ?? null, facilityIds: ids };
}

/** Checkbox list (`hospitalIds`) plus the legacy single `hospitalId` field. */
export function facilityIdsFromFormData(formData: FormData): string[] {
  const many = formData.getAll("hospitalIds").map((value) => String(value));
  const single = formData.get("hospitalId");
  return uniqueFacilityIds(single == null ? many : [...many, String(single)]);
}

/** "Facility A +5" — caller passes names already in display order. */
export function formatFacilityList(names: string[]): string {
  const cleaned = names.map((name) => name.trim()).filter(Boolean);
  if (cleaned.length === 0) return "—";
  if (cleaned.length === 1) return cleaned[0];
  return `${cleaned[0]} +${cleaned.length - 1}`;
}

/** Header label: the one facility name, or "All my facilities (N)". */
export function customerScopeLabel(facilities: Array<{ name: string }>): string {
  if (facilities.length === 1) return facilities[0].name;
  if (facilities.length === 0) return "No facility";
  return `All my facilities (${facilities.length})`;
}

export function portalFilterLabel(
  assigned: Array<{ name: string }>,
  selection: { facilities: Array<{ name: string }>; filterId: string; refused: boolean }
): string {
  if (selection.refused) return "Unavailable facility";
  if (assigned.length <= 1) return assigned[0]?.name || "your facility";
  if (selection.filterId === "ALL") return customerScopeLabel(assigned);
  return selection.facilities[0]?.name || customerScopeLabel(assigned);
}

/**
 * `ALL` or blank keeps every assigned facility.
 * An id that is not assigned returns no facilities (`refused`) so that
 * guessing another facility cannot widen the query.
 */
export function selectPortalFacilities<T extends { id: string }>(
  assigned: T[],
  requested: string | undefined | null
): { facilities: T[]; filterId: string; refused: boolean } {
  const raw = String(requested ?? "").trim();
  if (!raw || raw.toUpperCase() === "ALL") {
    return { facilities: assigned, filterId: "ALL", refused: false };
  }
  const match = assigned.filter((facility) => facility.id === raw);
  if (match.length === 0) {
    return { facilities: [], filterId: raw, refused: true };
  }
  return { facilities: match, filterId: raw, refused: false };
}

export function parsePortalPage(raw: string | undefined | null): number {
  const n = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return n;
}

export function clampPortalPage(
  page: number,
  total: number,
  pageSize = PORTAL_PAGE_SIZE
): number {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return Math.min(Math.max(page, 1), totalPages);
}

export function withPortalQuery(
  path: string,
  params: Record<string, string | number | undefined | null>
): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value == null || value === "") continue;
    if (key === "page" && (value === 1 || value === "1")) continue;
    if (key === "facility" && (value === "ALL" || value === "all")) continue;
    qs.set(key, String(value));
  }
  const q = qs.toString();
  return q ? `${path}?${q}` : path;
}

/**
 * Same rule the portal queries use: hospitalId FK or legacy hospId code.
 * A row matches if any assigned facility matches either field.
 */
export function equipmentMatchesFacilities(
  equipment: { hospitalId: string | null; hospId: string | null },
  facilities: Array<{ id: string; hospId: string }>
): boolean {
  return facilities.some(
    (facility) =>
      equipment.hospitalId === facility.id || equipment.hospId === facility.hospId
  );
}

export function countEquipmentForFacilities(
  rows: Array<{ hospitalId: string | null; hospId: string | null }>,
  facilities: Array<{ id: string; hospId: string }>
): number {
  return rows.filter((row) => equipmentMatchesFacilities(row, facilities)).length;
}

/** Detail URLs are allowed only when the record itself matches an assignment. */
export function customerCanOpenRecord(
  record: { hospitalId: string | null; hospId: string | null },
  facilities: Array<{ id: string; hospId: string }>
): boolean {
  return equipmentMatchesFacilities(record, facilities);
}

export function customerFacilitiesEquipmentWhere(
  organizationId: string,
  facilities: Array<{ id: string; hospId: string }>,
  extra?: Prisma.EquipmentWhereInput
): Prisma.EquipmentWhereInput {
  if (facilities.length === 0) {
    const none: Prisma.EquipmentWhereInput = { id: { in: ["__no_facility__"] } };
    if (!extra || Object.keys(extra).length === 0) {
      return { organizationId, AND: [none] };
    }
    return { organizationId, AND: [none, extra] };
  }
  const facilityOr: Prisma.EquipmentWhereInput = {
    OR: facilities.flatMap((facility) => [
      { hospitalId: facility.id },
      { hospId: facility.hospId },
    ]),
  };
  if (!extra || Object.keys(extra).length === 0) {
    return { organizationId, ...facilityOr };
  }
  return {
    organizationId,
    AND: [facilityOr, extra],
  };
}

/** Single-facility where clause. Kept so one-facility logins match the old query. */
export function customerFacilityEquipmentWhere(
  organizationId: string,
  facility: { id: string; hospId: string },
  extra?: Prisma.EquipmentWhereInput
): Prisma.EquipmentWhereInput {
  return customerFacilitiesEquipmentWhere(organizationId, [facility], extra);
}

export function equipmentFacilityLabel(
  equipment: {
    hospitalId: string | null;
    hospId: string | null;
    hospital?: { name: string } | null;
  },
  facilities: Array<{ id: string; hospId: string; name: string }>
): string {
  if (equipment.hospital?.name) return equipment.hospital.name;
  const byId = facilities.find((facility) => facility.id === equipment.hospitalId);
  if (byId) return byId.name;
  const byCode = facilities.find(
    (facility) => equipment.hospId != null && facility.hospId === equipment.hospId
  );
  if (byCode) return byCode.name;
  return equipment.hospId || "—";
}

/** Prefer the hospital FK, then the legacy facility code. */
export function assignedFacilityForEquipment<T extends { id: string; hospId: string }>(
  equipment: { hospitalId: string | null; hospId: string | null },
  facilities: T[]
): T | undefined {
  return (
    facilities.find((facility) => facility.id === equipment.hospitalId) ||
    facilities.find(
      (facility) => equipment.hospId != null && facility.hospId === equipment.hospId
    )
  );
}
