import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { PageHeader, EmptyState } from "@/components/ui";
import { createCustomerCmWorkOrderAction } from "@/lib/actions";
import { loadCustomerPortal } from "@/lib/tenant";
import {
  assignedFacilityForEquipment,
  customerFacilitiesEquipmentWhere,
  customerScopeLabel,
  selectPortalFacilities,
} from "@/lib/customer-facilities";

export const dynamic = "force-dynamic";

export default async function CustomerNewCmPage({
  searchParams,
}: {
  searchParams: { equipmentId?: string; facility?: string; error?: string };
}) {
  const { organizationId, facilities } = await loadCustomerPortal();
  const errorMessage = searchParams.error?.trim() || "";
  const selection = selectPortalFacilities(facilities, searchParams.facility);

  let activeFacility =
    facilities.length === 1
      ? facilities[0]
      : selection.facilities.length === 1
        ? selection.facilities[0]
        : null;

  if (
    !activeFacility &&
    !selection.refused &&
    facilities.length > 1 &&
    searchParams.equipmentId
  ) {
    const hinted = await prisma.equipment.findFirst({
      where: customerFacilitiesEquipmentWhere(organizationId, facilities, {
        id: searchParams.equipmentId,
      }),
      select: { hospitalId: true, hospId: true },
    });
    if (hinted) {
      activeFacility = assignedFacilityForEquipment(hinted, facilities) ?? null;
    }
  }

  const facilityName =
    activeFacility?.name ??
    (selection.refused ? "Unavailable facility" : customerScopeLabel(facilities));

  const equipment = activeFacility
    ? await prisma.equipment.findMany({
        where: customerFacilitiesEquipmentWhere(organizationId, [activeFacility], {
          status: "ACTIVE",
        }),
        orderBy: { controlNum: "asc" },
        take: 1000,
        select: {
          id: true,
          controlNum: true,
          description: true,
          model: true,
          manufacturer: true,
          location: true,
        },
      })
    : [];

  return (
    <div>
      <PageHeader
        title="Request CM work order"
        subtitle={activeFacility ? `Facility: ${facilityName}` : facilityName}
        actions={
          <Link href="/portal/work-orders" className="btn-secondary">
            Back
          </Link>
        }
      />

      {errorMessage ? (
        <div
          role="alert"
          className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <p className="font-medium">Could not submit CM request</p>
          <p className="mt-1">{errorMessage}</p>
        </div>
      ) : null}

      {selection.refused && facilities.length > 1 ? (
        <div
          role="alert"
          className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          That facility is not on your account.
        </div>
      ) : null}

      {facilities.length > 1 ? (
        <form method="get" className="card mb-4 max-w-2xl space-y-3">
          <div>
            <label className="label" htmlFor="facility">
              Facility *
            </label>
            <select
              className="input"
              id="facility"
              name="facility"
              required
              defaultValue={activeFacility?.id || ""}
            >
              <option value="" disabled>
                Select a facility…
              </option>
              {facilities.map((facility) => (
                <option key={facility.id} value={facility.id}>
                  {facility.name} ({facility.hospId})
                </option>
              ))}
            </select>
          </div>
          {searchParams.equipmentId ? (
            <input type="hidden" name="equipmentId" value={searchParams.equipmentId} />
          ) : null}
          <button type="submit" className="btn-secondary">
            Show equipment
          </button>
        </form>
      ) : null}

      {!activeFacility ? (
        <EmptyState message="Choose a facility to request service for its equipment." />
      ) : equipment.length === 0 ? (
        <EmptyState
          message={`No active equipment at ${facilityName} to request service for.`}
        />
      ) : (
        <form
          action={createCustomerCmWorkOrderAction}
          className="card max-w-2xl space-y-4"
        >
          <input type="hidden" name="facilityId" value={activeFacility.id} />
          <p className="text-sm text-slate-600">
            Submit corrective maintenance for equipment at{" "}
            <span className="font-semibold text-slate-900">{facilityName}</span>.
            Choose by <span className="font-semibold">Control #</span>.
          </p>
          <div>
            <label className="label" htmlFor="equipmentId">
              Control # *
            </label>
            <select
              className="input"
              id="equipmentId"
              name="equipmentId"
              required
              defaultValue={searchParams.equipmentId || ""}
            >
              <option value="" disabled>
                Select Control #…
              </option>
              {equipment.map((eq) => {
                const extra = [
                  eq.description || eq.model || "",
                  eq.location || "",
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <option key={eq.id} value={eq.id}>
                    {`Control # ${eq.controlNum}${extra ? ` — ${extra}` : ""}`}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="priority">
              Priority
            </label>
            <select
              className="input"
              id="priority"
              name="priority"
              defaultValue="ROUTINE"
            >
              <option value="STAT">STAT</option>
              <option value="URGENT">Urgent</option>
              <option value="ROUTINE">Routine</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="workRequested">
              Problem / description *
            </label>
            <textarea
              className="input"
              id="workRequested"
              name="workRequested"
              rows={4}
              required
              placeholder="Describe the issue or request…"
            />
          </div>
          <button type="submit" className="btn-primary">
            Submit CM request
          </button>
        </form>
      )}
    </div>
  );
}
