/**
 * Pure trial rules. Existing organizations stay out of this path:
 * trialStatus null means "not a trial". Creator and slug meut-demo
 * are never locked, even if trial columns were set by mistake.
 */

export const TRIAL_LENGTH_DAYS = 14;
export const TRIAL_REMINDER_DAYS = [10, 13] as const;
export type TrialReminderDay = (typeof TRIAL_REMINDER_DAYS)[number];

export const PROTECTED_TRIAL_SLUG = "meut-demo";

export const TRIAL_READ_ONLY_MESSAGE =
  "Your 14-day free trial has ended. This organization is read-only until you upgrade. Your data is still here and has not been deleted.";

export const TRIAL_STATUS = {
  TRIAL: "TRIAL",
  EXPIRED: "EXPIRED",
  CONVERTED: "CONVERTED",
} as const;

export type TrialAccessOrg = {
  slug: string;
  tier: string;
  trialStatus: string | null;
  trialEndsAt: Date | null;
};

export class TrialReadOnlyError extends Error {
  readonly digest = "TRIAL_READ_ONLY";
  constructor() {
    super(TRIAL_READ_ONLY_MESSAGE);
    this.name = "TrialReadOnlyError";
  }
}

export function isTrialReadOnlyError(error: unknown): error is TrialReadOnlyError {
  if (error instanceof TrialReadOnlyError) return true;
  if (!error || typeof error !== "object") return false;
  const digest = (error as { digest?: unknown }).digest;
  return digest === "TRIAL_READ_ONLY";
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Null status, Creator, the production demo slug, and converted (paid) orgs are never trials. */
export function isExemptFromTrialLock(org: TrialAccessOrg): boolean {
  if (org.slug === PROTECTED_TRIAL_SLUG) return true;
  if (org.tier === "CREATOR") return true;
  if (!org.trialStatus) return true;
  if (org.trialStatus === TRIAL_STATUS.CONVERTED) return true;
  return false;
}

export function isTrialReadOnly(org: TrialAccessOrg, now = new Date()): boolean {
  if (isExemptFromTrialLock(org)) return false;
  if (org.trialStatus === TRIAL_STATUS.EXPIRED) return true;
  if (org.trialStatus !== TRIAL_STATUS.TRIAL) return false;
  if (!org.trialEndsAt) return false;
  return org.trialEndsAt.getTime() <= now.getTime();
}

/** Whole days remaining, rounded up. Zero once the trial end has passed. */
export function trialDaysLeft(trialEndsAt: Date | null, now = new Date()): number {
  if (!trialEndsAt) return 0;
  const ms = trialEndsAt.getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.ceil(ms / DAY_MS);
}

export type TrialBannerState = {
  readOnly: boolean;
  daysLeft: number;
};

/** Banner only for orgs that actually signed up for a trial. */
export function trialBannerState(
  org: TrialAccessOrg,
  now = new Date()
): TrialBannerState | null {
  if (isExemptFromTrialLock(org)) return null;
  if (
    org.trialStatus !== TRIAL_STATUS.TRIAL &&
    org.trialStatus !== TRIAL_STATUS.EXPIRED
  ) {
    return null;
  }
  const readOnly = isTrialReadOnly(org, now);
  return {
    readOnly,
    daysLeft: readOnly ? 0 : trialDaysLeft(org.trialEndsAt, now),
  };
}

export type TrialReminderOrg = TrialAccessOrg & {
  trialStartedAt: Date | null;
  trialReminder10SentAt: Date | null;
  trialReminder13SentAt: Date | null;
};

export function trialStartDate(org: TrialReminderOrg): Date | null {
  if (org.trialStartedAt) return org.trialStartedAt;
  if (!org.trialEndsAt) return null;
  return addDays(org.trialEndsAt, -TRIAL_LENGTH_DAYS);
}

/**
 * Day-10 and day-13 reminders that have not been sent yet.
 * Catch-up is allowed until the trial ends. Expired, converted, Creator,
 * and meut-demo orgs are never selected.
 */
export function dueTrialReminders(
  org: TrialReminderOrg,
  now = new Date()
): TrialReminderDay[] {
  if (org.trialStatus !== TRIAL_STATUS.TRIAL) return [];
  if (isExemptFromTrialLock(org)) return [];
  if (!org.trialEndsAt || org.trialEndsAt.getTime() <= now.getTime()) return [];
  const start = trialStartDate(org);
  if (!start) return [];
  const due: TrialReminderDay[] = [];
  if (
    !org.trialReminder10SentAt &&
    now.getTime() >= addDays(start, 10).getTime()
  ) {
    due.push(10);
  }
  if (
    !org.trialReminder13SentAt &&
    now.getTime() >= addDays(start, 13).getTime()
  ) {
    due.push(13);
  }
  return due;
}

export function trialReminderContent(input: {
  organizationName: string;
  day: TrialReminderDay;
  trialEndsAt: Date;
  upgradeUrl: string;
  now?: Date;
}): { subject: string; text: string } {
  const daysLeft = Math.max(1, trialDaysLeft(input.trialEndsAt, input.now ?? new Date()));
  const when = input.trialEndsAt.toUTCString();
  const subject =
    daysLeft <= 1
      ? "Your MEUT free trial ends tomorrow"
      : `Your MEUT free trial ends in ${daysLeft} days`;
  const ending =
    daysLeft <= 1 ? "ends tomorrow" : `has ${daysLeft} days left`;
  const text = [
    `Hello,`,
    ``,
    `The free trial for ${input.organizationName} ${ending}.`,
    `This is the day-${input.day} reminder.`,
    `Trial ends: ${when}.`,
    ``,
    `Upgrade to keep editing equipment, work orders, and facilities:`,
    input.upgradeUrl,
    ``,
    `If the trial ends without a subscription, the organization becomes read-only. Your data is not deleted.`,
    ``,
    `— MEUT`,
  ].join("\n");
  return { subject, text };
}
