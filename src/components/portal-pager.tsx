import Link from "next/link";
import { PORTAL_PAGE_SIZE } from "@/lib/customer-facilities";

export function PortalPager({
  page,
  total,
  pageSize = PORTAL_PAGE_SIZE,
  hrefFor,
}: {
  page: number;
  total: number;
  pageSize?: number;
  hrefFor: (page: number) => string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  if (totalPages <= 1) {
    return (
      <p className="mt-3 text-xs text-slate-400">
        {total} record(s)
      </p>
    );
  }
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-slate-400">
        {from}–{to} of {total} · {pageSize} per page
      </p>
      <div className="flex items-center gap-2 text-sm">
        {page > 1 ? (
          <Link href={hrefFor(page - 1)} className="btn-secondary text-xs">
            ← Prev
          </Link>
        ) : null}
        <span className="tabular-nums text-slate-500">
          Page {page} of {totalPages}
        </span>
        {page < totalPages ? (
          <Link href={hrefFor(page + 1)} className="btn-secondary text-xs">
            Next →
          </Link>
        ) : null}
      </div>
    </div>
  );
}
