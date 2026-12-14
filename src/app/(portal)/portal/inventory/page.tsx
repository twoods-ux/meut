import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { PageHeader, StatusBadge, EmptyState } from "@/components/ui";
import { PortalPager } from "@/components/portal-pager";
import { loadCustomerPortal } from "@/lib/tenant";
import {
  PORTAL_PAGE_SIZE,
  clampPortalPage,
  customerFacilitiesEquipmentWhere,
  equipmentFacilityLabel,
  parsePortalPage,
  portalFilterLabel,
  selectPortalFacilities,
  withPortalQuery,
} from "@/lib/customer-facilities";
import { Search } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function CustomerInventoryPage({
  searchParams,
}: {
  searchParams: { q?: string; status?: string; facility?: string; page?: string };
}) {
  const { organizationId, facilities } = await loadCustomerPortal();
  const q = searchParams.q?.trim() || "";
  const statusFilter = searchParams.status || "ACTIVE";
  const selection = selectPortalFacilities(facilities, searchParams.facility);
  const scopeLabel = portalFilterLabel(facilities, selection);

  const extra: Prisma.EquipmentWhereInput = {};
  if (statusFilter === "ACTIVE") extra.status = "ACTIVE";
  else if (statusFilter === "RETIRED") extra.status = "RETIRED";
  if (q) {
    extra.OR = [
      { controlNum: { contains: q } },
      { serial: { contains: q } },
      { manufacturer: { contains: q } },
      { model: { contains: q } },
      { description: { contains: q } },
      { location: { contains: q } },
    ];
  }

  const where = customerFacilitiesEquipmentWhere(
    organizationId,
    selection.facilities,
    extra
  );
  const total = await prisma.equipment.count({ where });
  const page = clampPortalPage(parsePortalPage(searchParams.page), total);
  const equipment = await prisma.equipment.findMany({
    where,
    include: { department: true, hospital: { select: { name: true } } },
    orderBy: { controlNum: "asc" },
    skip: (page - 1) * PORTAL_PAGE_SIZE,
    take: PORTAL_PAGE_SIZE,
  });

  const listHref = (nextPage: number) =>
    withPortalQuery("/portal/inventory", {
      q,
      status: statusFilter,
      facility: selection.refused ? undefined : selection.filterId,
      page: nextPage,
    });

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle={`${scopeLabel} · view by Control #`}
      />
      {selection.refused ? (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          That facility is not on your account.
        </div>
      ) : null}
      <form method="get" className="card mb-5 flex flex-wrap items-end gap-3 !p-4">
        <div className="min-w-[200px] flex-1">
          <label className="label" htmlFor="q">
            Look-up
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input pl-9"
              id="q"
              name="q"
              placeholder="Control #, serial, model…"
              defaultValue={q}
            />
          </div>
        </div>
        <div className="w-full sm:w-56">
          <label className="label" htmlFor="facility">
            Facility
          </label>
          <select
            className="input"
            id="facility"
            name="facility"
            defaultValue={selection.refused ? "ALL" : selection.filterId}
          >
            <option value="ALL">All my facilities</option>
            {facilities.map((facility) => (
              <option key={facility.id} value={facility.id}>
                {facility.name} ({facility.hospId})
              </option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-44">
          <label className="label" htmlFor="status">
            Status
          </label>
          <select
            className="input"
            id="status"
            name="status"
            defaultValue={statusFilter}
          >
            <option value="ACTIVE">Active only</option>
            <option value="RETIRED">Retired only</option>
            <option value="ALL">All equipment</option>
          </select>
        </div>
        <button type="submit" className="btn-secondary">
          Find
        </button>
      </form>
      {equipment.length === 0 ? (
        <EmptyState
          title="No equipment found"
          message="No inventory is linked to this facility view."
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Control #</th>
                <th>Facility</th>
                <th>Description</th>
                <th>Manufacturer</th>
                <th>Model</th>
                <th>Location</th>
                <th>Dept</th>
                <th>PM</th>
                <th>PM Cycle Start</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {equipment.map((e) => (
                <tr key={e.id}>
                  <td>
                    <Link
                      href={`/portal/inventory/${e.id}`}
                      className="link-brand"
                    >
                      {e.controlNum}
                    </Link>
                  </td>
                  <td className="max-w-[180px] truncate">
                    {equipmentFacilityLabel(e, facilities)}
                  </td>
                  <td className="max-w-[220px] truncate">
                    {e.description || "—"}
                  </td>
                  <td>{e.manufacturer || "—"}</td>
                  <td>{e.model || "—"}</td>
                  <td>{e.location || "—"}</td>
                  <td>{e.department?.name || e.costCtr || "—"}</td>
                  <td>
                    {e.onPm ? (
                      <span className="badge bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-600/15">
                        {e.pmSchedule1 || "Yes"}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>{e.pmCycleStart ? formatDate(e.pmCycleStart) : "—"}</td>
                  <td>
                    <StatusBadge status={e.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <PortalPager page={page} total={total} hrefFor={listHref} />
      <p className="mt-1 text-xs text-slate-400">Read-only</p>
    </div>
  );
}
