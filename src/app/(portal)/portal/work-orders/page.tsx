import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { PageHeader, StatusBadge, EmptyState } from "@/components/ui";
import { PortalPager } from "@/components/portal-pager";
import { formatDate } from "@/lib/utils";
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
import { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function CustomerWorkOrdersPage({
  searchParams,
}: {
  searchParams: { status?: string; type?: string; facility?: string; page?: string };
}) {
  const { organizationId, facilities } = await loadCustomerPortal();
  const status = searchParams.status || "OPEN";
  const typeFilter = searchParams.type || "ALL";
  const selection = selectPortalFacilities(facilities, searchParams.facility);
  const scopeLabel = portalFilterLabel(facilities, selection);

  const where: Prisma.WorkOrderWhereInput = {
    organizationId,
    equipment: customerFacilitiesEquipmentWhere(organizationId, selection.facilities),
  };
  if (typeFilter === "CM" || typeFilter === "PM") {
    where.type = typeFilter;
  }
  if (status === "OPEN") where.status = "OPEN";
  else if (status === "CLOSED") where.status = "CLOSED";

  const total = await prisma.workOrder.count({ where });
  const page = clampPortalPage(parsePortalPage(searchParams.page), total);
  const wos = await prisma.workOrder.findMany({
    where,
    include: {
      equipment: { include: { hospital: { select: { name: true } } } },
      assignedTech: true,
    },
    orderBy: { dateOpened: "desc" },
    skip: (page - 1) * PORTAL_PAGE_SIZE,
    take: PORTAL_PAGE_SIZE,
  });

  const facilityParam = selection.refused ? undefined : selection.filterId;

  function chip(href: string, label: string, active: boolean) {
    return (
      <Link
        href={href}
        className={`btn-secondary text-xs ${active ? "ring-2 ring-sky-400" : ""}`}
      >
        {label}
      </Link>
    );
  }

  const hrefFor = (next: { status?: string; type?: string; page?: number }) =>
    withPortalQuery("/portal/work-orders", {
      status: next.status ?? status,
      type: next.type ?? typeFilter,
      facility: facilityParam,
      page: next.page,
    });

  return (
    <div>
      <PageHeader
        title="Work orders"
        subtitle={scopeLabel}
        actions={
          <Link href="/portal/work-orders/new" className="btn-primary">
            Request CM
          </Link>
        }
      />

      {selection.refused ? (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          That facility is not on your account.
        </div>
      ) : null}

      <form method="get" className="card mb-4 flex flex-wrap items-end gap-3 !p-4">
        <div className="w-full sm:w-64">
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
        <input type="hidden" name="status" value={status} />
        {typeFilter !== "ALL" ? (
          <input type="hidden" name="type" value={typeFilter} />
        ) : null}
        <button type="submit" className="btn-secondary">
          Apply
        </button>
      </form>

      <div className="mb-4 flex flex-wrap gap-2">
        {chip(hrefFor({ status: "OPEN", page: 1 }), "Open", status === "OPEN")}
        {chip(hrefFor({ status: "CLOSED", page: 1 }), "Closed", status === "CLOSED")}
        {chip(hrefFor({ status: "ALL", page: 1 }), "All", status === "ALL")}
        <span className="mx-1 hidden h-8 w-px bg-slate-200 sm:inline-block" />
        {chip(hrefFor({ type: "ALL", page: 1 }), "CM + PM", typeFilter === "ALL")}
        {chip(hrefFor({ type: "CM", page: 1 }), "CM only", typeFilter === "CM")}
        {chip(hrefFor({ type: "PM", page: 1 }), "PM only", typeFilter === "PM")}
      </div>

      {wos.length === 0 ? (
        <EmptyState message="No work orders for this facility view." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>WO</th>
                <th>Type</th>
                <th>Facility</th>
                <th>Control #</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Opened</th>
                <th>Closed</th>
                <th>Tech</th>
                <th>Work Requested</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {wos.map((wo) => (
                <tr key={wo.id}>
                  <td>
                    <Link
                      href={`/portal/work-orders/${wo.id}`}
                      className="link-brand"
                    >
                      {wo.woNumber}
                    </Link>
                  </td>
                  <td>
                    <span className="badge bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-600/15">
                      {wo.type}
                    </span>
                  </td>
                  <td className="max-w-[180px] truncate">
                    {equipmentFacilityLabel(wo.equipment, facilities)}
                  </td>
                  <td>
                    <Link
                      href={`/portal/inventory/${wo.equipmentId}`}
                      className="link-brand"
                    >
                      {wo.controlNum || wo.equipment.controlNum}
                    </Link>
                  </td>
                  <td>{wo.priority || (wo.type === "PM" ? "PM" : "—")}</td>
                  <td>
                    <StatusBadge status={wo.status} />
                  </td>
                  <td>{formatDate(wo.dateOpened)}</td>
                  <td>{formatDate(wo.dateClosed)}</td>
                  <td>
                    {wo.assignedTech?.name || wo.assignedTechCode || "—"}
                  </td>
                  <td className="max-w-md truncate">
                    {wo.workRequested || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <PortalPager
        page={page}
        total={total}
        hrefFor={(nextPage) => hrefFor({ page: nextPage })}
      />
    </div>
  );
}
