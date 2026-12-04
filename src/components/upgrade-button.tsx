"use client";

import { useState } from "react";
import Link from "next/link";

/** Starts the existing Stripe Checkout flow (Starter, monthly). */
export function UpgradeButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upgrade() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier: "STARTER", interval: "MONTHLY" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Checkout failed");
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      throw new Error(data.message || "No checkout URL returned");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Checkout failed");
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="btn-primary px-3 py-1.5 text-sm"
        onClick={upgrade}
        disabled={busy}
      >
        {busy ? "Opening checkout…" : "Upgrade"}
      </button>
      <Link
        href="/pricing"
        className="text-sm font-semibold text-[#2f56a8] underline-offset-2 hover:underline"
      >
        See plans
      </Link>
      {error ? <span className="text-sm text-rose-700">{error}</span> : null}
    </span>
  );
}
