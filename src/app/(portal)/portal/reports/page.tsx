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
import { PrintButton } from "@/components/print-button";
import { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

function closedRange(from: string, to: string): Prisma.DateTimeFilter | undefined {
  const dateClosed: Prisma.DateTimeFilter = {};
  if (from) {
    const start = new Date(from);
    if (!Number.isNaN(start.getTime())) {
      start.setHours(0, 0, 0, 0);
      dateClosed.gte = start;
    }
  }
  if (to) {
    const end = new Date(to);
    if (!Number.isNaN(end.getTime())) {
      end.setHours(23, 59, 59, 999);
      dateClosed.lte = end;
    }
  }
  return Object.keys(dateClosed).length > 0 ? dateClosed : undefined;
}

export default async function CustomerReportsPage({
  searchParams,
}: {
  searchParams: { type?: string; from?: string; to?: string; facility?: string; page?: string };
}) {
  const { organizationId, facilities, organizationName } = await loadCustomerPortal();
  const typeFilter = searchParams.type || "ALL";
  const from = searchParams.from?.trim() || "";
  const to = searchParams.to?.trim() || "";
  const selection = selectPortalFacilities(facilities, searchParams.facility);
  const scopeLabel = portalFilterLabel(facilities, selection);

  const where: Prisma.WorkOrderWhereInput = {
    organizationId,
    status: "CLOSED",
    equipment: customerFacilitiesEquipmentWhere(organizationId, selection.facilities),
  };
  if (typeFilter === "CM" || typeFilter === "PM") {
    where.type = typeFilter;
  }
  const dateClosed = closedRange(from, to);
  if (dateClosed) where.dateClosed = dateClosed;

  const total = await prisma.workOrder.count({ where });
  const page = clampPortalPage(parsePortalPage(searchParams.page), total);
  const wos = await prisma.workOrder.findMany({
    where,
    include: {
      equipment: { include: { hospital: { select: { name: true } } } },
      assignedTech: true,
      closedBy: true,
    },
    orderBy: { dateClosed: "desc" },
    skip: (page - 1) * PORTAL_PAGE_SIZE,
    take: PORTAL_PAGE_SIZE,
  });

  const facilityParam = selection.refused ? undefined : selection.filterId;
  const printHref = withPortalQuery("/portal/reports/print", {
    type: typeFilter,
    from,
    to,
    facility: facilityParam,
  });

  function chip(href: string, label: string, active: boolean) {
    return (
      <Link
        href={href}
        className={`btn-secondary text-xs print:hidden ${active ? "ring-2 ring-sky-400" : ""}`}
      >
        {label}
      </Link>
    );
  }

  const hrefFor = (next: { type?: string; page?: number }) =>
    withPortalQuery("/portal/reports", {
      type: next.type ?? typeFilter,
      from,
      to,
      facility: facilityParam,
      page: next.page,
    });

  const printTitle =
    selection.filterId === "ALL" && facilities.length !== 1
      ? scopeLabel
      : scopeLabel || organizationName || "Facility";

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Completed reports"
          subtitle={`Closed CM and PM work orders for ${scopeLabel}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Link href={printHref} className="btn-secondary">
                Print view
              </Link>
              <PrintButton label="Print" />
            </div>
          }
        />
      </div>

      <div className="mb-2 hidden print:block">
        <h1 className="text-xl font-bold text-slate-900">
          Completed reports — {printTitle}
        </h1>
        <p className="text-sm text-slate-600">
          {typeFilter === "ALL" ? "CM + PM" : typeFilter}
          {from || to ? ` · ${from || "…"} → ${to || "…"}` : ""} · {total}{" "}
          record(s)
        </p>
      </div>

      {selection.refused ? (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 print:hidden"
        >
          That facility is not on your account.
        </div>
      ) : null}

      <form
        method="get"
        className="card mb-4 flex flex-wrap items-end gap-3 !p-4 print:hidden"
      >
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
        <div className="w-full sm:w-40">
          <label className="label" htmlFor="type">
            Type
          </label>
          <select
            className="input"
            id="type"
            name="type"
            defaultValue={typeFilter}
          >
            <option value="ALL">CM + PM</option>
            <option value="CM">CM only</option>
            <option value="PM">PM only</option>
          </select>
        </div>
        <div className="w-full sm:w-44">
          <label className="label" htmlFor="from">
            Closed from
          </label>
          <input
            className="input"
            type="date"
            id="from"
            name="from"
            defaultValue={from}
          />
        </div>
        <div className="w-full sm:w-44">
          <label className="label" htmlFor="to">
            Closed to
          </label>
          <input className="input" type="date" id="to" name="to" defaultValue={to} />
        </div>
        <button type="submit" className="btn-primary">
          Apply
        </button>
        {(from || to || typeFilter !== "ALL" || selection.filterId !== "ALL") && (
          <Link href="/portal/reports" className="btn-secondary">
            Clear
          </Link>
        )}
      </form>

      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        {chip(hrefFor({ type: "ALL", page: 1 }), "CM + PM", typeFilter === "ALL")}
        {chip(hrefFor({ type: "CM", page: 1 }), "CM only", typeFilter === "CM")}
        {chip(hrefFor({ type: "PM", page: 1 }), "PM only", typeFilter === "PM")}
      </div>

      {wos.length === 0 ? (
        <EmptyState message="No completed CM or PM reports for this facility view." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>WO</th>
                <th>Type</th>
                <th>Facility</th>
                <th>Control #</th>
                <th>Closed</th>
                <th>Tech</th>
                <th>Work requested</th>
                <th>Work performed</th>
                <th className="print:hidden"> </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {wos.map((wo) => (
                <tr key={wo.id}>
                  <td>
                    <Link
                      href={`/portal/work-orders/${wo.id}`}
                      className="link-brand print:text-slate-900 print:no-underline"
                    >
                      {wo.woNumber}
                    </Link>
                  </td>
                  <td>
                    <span className="badge bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-600/15">
                      {wo.type}
                    </span>
                  </td>
                  <td>{equipmentFacilityLabel(wo.equipment, facilities)}</td>
                  <td>{wo.controlNum || wo.equipment.controlNum}</td>
                  <td>{formatDate(wo.dateClosed)}</td>
                  <td>
                    {wo.closedBy?.name ||
                      wo.assignedTech?.name ||
                      wo.assignedTechCode ||
                      "—"}
                  </td>
                  <td className="max-w-xs truncate">
                    {wo.workRequested || "—"}
                  </td>
                  <td className="max-w-xs truncate">
                    {wo.workPerformed || "—"}
                  </td>
                  <td className="print:hidden">
                    <StatusBadge status={wo.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="print:hidden">
        <PortalPager
          page={page}
          total={total}
          hrefFor={(nextPage) => hrefFor({ page: nextPage })}
        />
      </div>
    </div>
  );
}
