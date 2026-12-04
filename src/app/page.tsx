import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { SiteFooter } from "@/components/site-footer";

export default async function Home() {
  const session = await getServerSession(authOptions);
  if (session?.user?.role === "CUSTOMER") redirect("/portal/inventory");
  if (session?.user) redirect("/dashboard");

  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)]">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <Image
            src="/meut-logo.png"
            alt="M.E.U.T."
            width={140}
            height={48}
            className="h-10 w-auto"
            priority
          />
          <div className="flex items-center gap-3 text-sm">
            <Link
              href="/login"
              className="font-semibold text-slate-600 hover:text-slate-900"
            >
              Log in
            </Link>
            <Link href="/signup" className="btn-primary px-4 py-2">
              Start free trial
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center px-4 py-16 text-center sm:py-24">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#4070D0]">
          Medical Equipment User Tracking
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          CMMS for biomedical and clinical engineering
        </h1>
        <p className="mt-4 max-w-xl text-slate-500">
          Track equipment, preventive maintenance, and work orders for your
          shop. Start a 14-day free trial — no credit card.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link href="/signup" className="btn-primary px-5 py-2.5">
            Start 14-day free trial
          </Link>
          <Link href="/pricing" className="btn-secondary px-5 py-2.5">
            View pricing
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
