import { prisma } from "./prisma";
import { withTrialWriteBypass } from "./trial-bypass";
import { sendEmail, emailConfigured } from "./email";
import { getAppUrl } from "./stripe";
import {
  PROTECTED_TRIAL_SLUG,
  TRIAL_STATUS,
  dueTrialReminders,
  trialReminderContent,
  type TrialReminderDay,
  type TrialReminderOrg,
} from "./trial-policy";

export type TrialJobReminder = {
  organizationId: string;
  day: TrialReminderDay;
  status: "sent" | "already_sent" | "no_recipient" | "failed" | "skipped";
};

export type TrialJobResult = {
  ok: true;
  emailConfigured: boolean;
  expired: number;
  reminders: TrialJobReminder[];
};

const reminderSelect = {
  id: true,
  name: true,
  slug: true,
  tier: true,
  trialStatus: true,
  trialStartedAt: true,
  trialEndsAt: true,
  trialReminder10SentAt: true,
  trialReminder13SentAt: true,
} as const;

function asReminderOrg(row: {
  slug: string;
  tier: string;
  trialStatus: string | null;
  trialStartedAt: Date | null;
  trialEndsAt: Date | null;
  trialReminder10SentAt: Date | null;
  trialReminder13SentAt: Date | null;
}): TrialReminderOrg {
  return row;
}

/**
 * Idempotent daily maintenance: expire unpaid trials and send the day-10
 * and day-13 reminders at most once. Creator and meut-demo are excluded.
 */
export async function runTrialMaintenance(now = new Date()): Promise<TrialJobResult> {
  const expired = await withTrialWriteBypass(() =>
    prisma.organization.updateMany({
      where: {
        trialStatus: TRIAL_STATUS.TRIAL,
        trialEndsAt: { lte: now },
        slug: { not: PROTECTED_TRIAL_SLUG },
        tier: { not: "CREATOR" },
      },
      data: { trialStatus: TRIAL_STATUS.EXPIRED },
    })
  );

  const configured = emailConfigured();
  if (!configured) {
    return {
      ok: true,
      emailConfigured: false,
      expired: expired.count,
      reminders: [],
    };
  }

  const orgs = await prisma.organization.findMany({
    where: {
      trialStatus: TRIAL_STATUS.TRIAL,
      trialEndsAt: { gt: now },
      slug: { not: PROTECTED_TRIAL_SLUG },
      tier: { not: "CREATOR" },
    },
    select: reminderSelect,
  });

  const upgradeUrl = `${getAppUrl()}/pricing`;
  const reminders: TrialJobReminder[] = [];

  for (const org of orgs) {
    const due = dueTrialReminders(asReminderOrg(org), now);
    for (const day of due) {
      reminders.push(await sendReminder(org, day, now, upgradeUrl));
    }
  }

  return {
    ok: true,
    emailConfigured: true,
    expired: expired.count,
    reminders,
  };
}

async function sendReminder(
  org: {
    id: string;
    name: string;
    trialEndsAt: Date | null;
    trialStatus: string | null;
  },
  day: TrialReminderDay,
  now: Date,
  upgradeUrl: string
): Promise<TrialJobReminder> {
  if (!org.trialEndsAt) {
    return { organizationId: org.id, day, status: "skipped" };
  }
  const supervisor = await prisma.user.findFirst({
    where: {
      organizationId: org.id,
      role: "SUPERVISOR",
      active: true,
      email: { not: null },
    },
    orderBy: { createdAt: "asc" },
    select: { email: true },
  });
  const to = supervisor?.email?.trim();
  if (!to) return { organizationId: org.id, day, status: "no_recipient" };

  const stamp =
    day === 10
      ? { trialReminder10SentAt: null as null }
      : { trialReminder13SentAt: null as null };
  const claimed = await withTrialWriteBypass(() =>
    prisma.organization.updateMany({
      where: {
        id: org.id,
        trialStatus: TRIAL_STATUS.TRIAL,
        ...stamp,
      },
      data:
        day === 10
          ? { trialReminder10SentAt: now }
          : { trialReminder13SentAt: now },
    })
  );
  if (claimed.count !== 1) {
    return { organizationId: org.id, day, status: "already_sent" };
  }

  const content = trialReminderContent({
    organizationName: org.name,
    day,
    trialEndsAt: org.trialEndsAt,
    upgradeUrl,
    now,
  });
  try {
    const result = await sendEmail({ to, subject: content.subject, text: content.text });
    if (!result.delivered) {
      await clearReminderStamp(org.id, day);
      return { organizationId: org.id, day, status: "skipped" };
    }
    return { organizationId: org.id, day, status: "sent" };
  } catch (error) {
    console.error("[trial-reminder]", org.id, day, error);
    await clearReminderStamp(org.id, day);
    return { organizationId: org.id, day, status: "failed" };
  }
}

async function clearReminderStamp(organizationId: string, day: TrialReminderDay) {
  await withTrialWriteBypass(() =>
    prisma.organization.update({
      where: { id: organizationId },
      data:
        day === 10
          ? { trialReminder10SentAt: null }
          : { trialReminder13SentAt: null },
    })
  );
}
