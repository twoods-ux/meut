import { prisma } from "@/lib/prisma";
import { trialBannerState, TRIAL_READ_ONLY_MESSAGE } from "@/lib/trial-policy";
import { UpgradeButton } from "@/components/upgrade-button";

export async function TrialBanner({
  organizationId,
  role,
}: {
  organizationId: string;
  role?: string | null;
}) {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      slug: true,
      tier: true,
      trialStatus: true,
      trialEndsAt: true,
    },
  });
  if (!org) return null;
  const state = trialBannerState(org);
  if (!state) return null;

  const daysLabel =
    state.daysLeft === 1 ? "1 day left" : `${state.daysLeft} days left`;

  return (
    <div
      className={
        state.readOnly
          ? "mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 print:hidden"
          : "mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 print:hidden"
      }
      role="status"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p>
          {state.readOnly ? (
            TRIAL_READ_ONLY_MESSAGE
          ) : (
            <>
              <span className="font-semibold">Free trial:</span> {daysLabel}. No
              credit card is required until you upgrade.
            </>
          )}
        </p>
        {role === "SUPERVISOR" ? (
          <UpgradeButton />
        ) : (
          <p className="text-xs font-medium">
            Ask a supervisor to upgrade this organization.
          </p>
        )}
      </div>
    </div>
  );
}
