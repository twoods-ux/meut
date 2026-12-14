import { redirect } from "next/navigation";
import { loadCustomerPortal } from "@/lib/tenant";
import { customerScopeLabel } from "@/lib/customer-facilities";
import { CustomerSidebar } from "@/components/customer-sidebar";
import { SiteFooter } from "@/components/site-footer";
import { TrialBanner } from "@/components/trial-banner";

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let session;
  try {
    session = await loadCustomerPortal();
  } catch {
    redirect("/login");
  }
  if (session.facilities.length === 0) redirect("/login");

  const scopeLabel = customerScopeLabel(session.facilities);

  return (
    <div className="flex min-h-screen bg-[var(--background)] print:block print:bg-white">
      <div className="shrink-0 print:hidden">
        <CustomerSidebar userName={session.name} facilityName={scopeLabel} />
      </div>
      <main className="flex min-w-0 flex-1 flex-col overflow-auto print:block print:overflow-visible">
        <div className="app-chrome-bar sticky top-0 z-10 border-b border-slate-200/80 bg-white/80 px-4 py-3 backdrop-blur-md sm:px-6 lg:px-8 print:hidden">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
              Customer Portal
            </p>
            <p className="truncate text-sm font-medium text-slate-600">
              {scopeLabel}
            </p>
          </div>
        </div>
        <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8 print:max-w-none print:px-0 print:py-0">
          <TrialBanner
            organizationId={session.organizationId}
            role={session.role}
          />
          {children}
        </div>
        <SiteFooter />
      </main>
    </div>
  );
}
