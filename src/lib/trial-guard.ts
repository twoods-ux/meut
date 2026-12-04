import { prisma } from "./prisma";
import { isTrialReadOnly, TrialReadOnlyError } from "./trial-policy";

export async function assertOrganizationWritable(organizationId: string): Promise<void> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      slug: true,
      tier: true,
      trialStatus: true,
      trialEndsAt: true,
    },
  });
  if (!org) throw new Error("Organization not found");
  if (isTrialReadOnly(org)) throw new TrialReadOnlyError();
}
