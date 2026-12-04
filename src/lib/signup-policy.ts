export const SIGNUP_RATE_LIMIT = 5;
export const SIGNUP_RATE_WINDOW_MS = 60 * 60 * 1000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9._-]{2,64}$/;

export type TrialSignupInput = {
  companyName: string;
  supervisorName: string;
  username: string;
  email: string;
  password: string;
};

export type NormalizedTrialSignup = {
  companyName: string;
  supervisorName: string;
  username: string;
  email: string;
  password: string;
};

export function clientIpFromForwarded(
  forwardedFor: string | null,
  realIp: string | null
): string {
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const real = realIp?.trim();
  if (real) return real.slice(0, 64);
  return "unknown";
}

export function validateTrialSignup(
  input: TrialSignupInput
): { ok: true; value: NormalizedTrialSignup } | { ok: false; error: string } {
  const companyName = input.companyName.trim();
  const supervisorName = input.supervisorName.trim();
  const username = input.username.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (!companyName || !supervisorName || !username || !email || !password) {
    return {
      ok: false,
      error: "Company name, supervisor name, username, email, and password are required",
    };
  }
  if (companyName.length > 120) {
    return { ok: false, error: "Company name must be 120 characters or fewer" };
  }
  if (supervisorName.length > 120) {
    return { ok: false, error: "Supervisor name must be 120 characters or fewer" };
  }
  if (!USERNAME_RE.test(username)) {
    return {
      ok: false,
      error: "Username must be 2–64 characters (letters, numbers, . _ - only)",
    };
  }
  if (email.length > 200 || !EMAIL_RE.test(email)) {
    return { ok: false, error: "Enter a valid email address" };
  }
  if (password.length < 6) {
    return { ok: false, error: "Password must be at least 6 characters" };
  }
  if (password.length > 200) {
    return { ok: false, error: "Password must be 200 characters or fewer" };
  }
  return {
    ok: true,
    value: { companyName, supervisorName, username, email, password },
  };
}

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

export function resetSignupRateLimits(): void {
  buckets.clear();
}

export function consumeSignupRateLimit(
  ip: string,
  now = Date.now(),
  limit = SIGNUP_RATE_LIMIT,
  windowMs = SIGNUP_RATE_WINDOW_MS
): { ok: true } | { ok: false; retryAfterSec: number } {
  const key = ip.trim() || "unknown";
  const existing = buckets.get(key);
  if (!existing || now >= existing.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true };
  }
  if (existing.count >= limit) {
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return { ok: true };
}

export function signupRateLimitMessage(retryAfterSec: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterSec / 60));
  return `Too many signup attempts from this network. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
