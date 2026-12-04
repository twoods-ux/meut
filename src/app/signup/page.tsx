"use client";

import Image from "next/image";
import Link from "next/link";
import { FormEvent, useMemo, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signupOrganization } from "@/lib/actions";
import { LICENSE_TIERS, TIER_ORDER, type SellableTier } from "@/lib/license";
import { SiteFooter } from "@/components/site-footer";

function SignupForm() {
  const router = useRouter();
  const search = useSearchParams();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const defaultTier = (search.get("tier") || "") as SellableTier;
  const checkoutSessionId = search.get("session_id") || "";
  const planHint = useMemo(() => {
    if (!TIER_ORDER.includes(defaultTier)) return "";
    return LICENSE_TIERS[defaultTier].name;
  }, [defaultTier]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const fd = new FormData(e.currentTarget);
    if (checkoutSessionId) {
      fd.set("checkoutSessionId", checkoutSessionId);
    }
    const res = await signupOrganization(fd);
    if (!res.ok) {
      setLoading(false);
      setError(res.error);
      return;
    }

    setLoading(false);
    if (res.claimedCheckout) {
      router.push("/login?billing=claimed");
      router.refresh();
      return;
    }
    router.push("/login?signup=trial");
    router.refresh();
  }

  return (
    <div className="auth-shell !flex-col !justify-between gap-6">
      <div className="flex w-full flex-1 items-center justify-center py-4">
      <div className="auth-card">
        <div className="mb-1 flex justify-center">
          <Image
            src="/meut-logo.png"
            alt="M.E.U.T."
            width={320}
            height={120}
            className="h-auto w-full max-w-[260px]"
            priority
          />
        </div>
        <p className="mb-1 text-center text-sm font-medium text-slate-600">
          Medical Equipment User Tracking
        </p>
        <p className="mb-2 text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
          14-day free trial
        </p>
        <p className="mb-4 text-center text-sm text-slate-500">
          Create your organization and supervisor login. No credit card.
          {planHint ? (
            <>
              {" "}
              You can upgrade to <strong>{planHint}</strong> anytime.
            </>
          ) : null}
        </p>
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="label" htmlFor="orgName">
              Company name
            </label>
            <input
              className="input"
              id="orgName"
              name="orgName"
              required
              placeholder="Acme Clinical Engineering"
            />
          </div>
          <div>
            <label className="label" htmlFor="name">
              Supervisor name
            </label>
            <input className="input" id="name" name="name" required autoComplete="name" />
          </div>
          <div>
            <label className="label" htmlFor="username">
              Username
            </label>
            <input
              className="input"
              id="username"
              name="username"
              required
              autoComplete="username"
            />
          </div>
          <div>
            <label className="label" htmlFor="email">
              Email
            </label>
            <input
              className="input"
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="label !mb-0" htmlFor="password">
                Password
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-500">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                />
                Show password
              </label>
            </div>
            <input
              className="input"
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
            />
          </div>
          {planHint ? (
            <input type="hidden" name="tier" value={defaultTier} />
          ) : null}
          {checkoutSessionId ? (
            <input type="hidden" name="checkoutSessionId" value={checkoutSessionId} />
          ) : null}
          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-200">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            className="btn-primary w-full py-2.5 text-[15px]"
            disabled={loading}
          >
            {loading ? "Creating…" : "Start 14-day free trial"}
          </button>
        </form>
        <p className="mt-6 text-center text-xs text-slate-400">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
          >
            Log in
          </Link>
          {" · "}
          <Link
            href="/pricing"
            className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
          >
            Pricing
          </Link>
        </p>
        <p className="mt-3 text-center text-xs text-slate-400">
          Having trouble?{" "}
          <a
            href="mailto:support@meut.app"
            className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
          >
            support@meut.app
          </a>
        </p>
      </div>
      </div>
      <SiteFooter variant="dark" />
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="auth-shell">
          <div className="auth-card text-center text-sm text-slate-500">
            Loading…
          </div>
        </div>
      }
    >
      <SignupForm />
    </Suspense>
  );
}
