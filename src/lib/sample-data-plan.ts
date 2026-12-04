/** Deletes are always scoped to one organization and to seeded rows. */
export function sampleScope(organizationId: string): {
  organizationId: string;
  isSample: true;
} {
  const id = organizationId.trim();
  if (!id) throw new Error("organizationId is required to clear sample data");
  return { organizationId: id, isSample: true };
}

/** Keep a seeded row when a non-sample record still points at it. */
export function idsNotReferenced(
  candidateIds: string[],
  referencedIds: Array<string | null | undefined>
): string[] {
  const referenced = new Set(
    referencedIds.filter((id): id is string => Boolean(id))
  );
  return candidateIds.filter((id) => !referenced.has(id));
}

export const SAMPLE_LABEL = "SAMPLE —";
export const SAMPLE_PORTAL_PASSWORD = "SampleOnly-14";

export function samplePortalUsername(slug: string): string {
  const safe = slug.toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 48);
  return `sample.${safe || "org"}`.slice(0, 64);
}

export function samplePortalEmail(slug: string): string {
  const safe = slug.toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40);
  return `sample+${safe || "org"}@example.invalid`;
}
