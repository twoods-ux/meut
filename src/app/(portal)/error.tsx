"use client";

import { TRIAL_READ_ONLY_MESSAGE } from "@/lib/trial-policy";

export default function PortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const trial =
    error.digest === "TRIAL_READ_ONLY" ||
    error.message.includes("read-only until you upgrade");

  return (
    <div className="card max-w-xl">
      <h1 className="text-lg font-semibold text-slate-900">
        {trial ? "Organization is read-only" : "Something went wrong"}
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        {trial
          ? TRIAL_READ_ONLY_MESSAGE
          : "This request could not be completed. Ask your biomed shop if the trial has ended."}
      </p>
      <button type="button" className="btn-secondary mt-4" onClick={reset}>
        Back
      </button>
    </div>
  );
}
