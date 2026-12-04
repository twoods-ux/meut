import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addDays,
  dueTrialReminders,
  isTrialReadOnly,
  trialBannerState,
  trialDaysLeft,
  trialReminderContent,
  TRIAL_LENGTH_DAYS,
  TRIAL_READ_ONLY_MESSAGE,
  type TrialReminderOrg,
} from "./trial-policy";

const start = new Date("2026-01-01T00:00:00.000Z");
const ends = addDays(start, TRIAL_LENGTH_DAYS);

function trial(overrides: Partial<TrialReminderOrg> = {}): TrialReminderOrg {
  return {
    slug: "riverside-biomed",
    tier: "STARTER",
    trialStatus: "TRIAL",
    trialStartedAt: start,
    trialEndsAt: ends,
    trialReminder10SentAt: null,
    trialReminder13SentAt: null,
    ...overrides,
  };
}

describe("isTrialReadOnly", () => {
  it("leaves existing orgs, Creator, meut-demo, and converted orgs writable", () => {
    const past = addDays(ends, 3);
    assert.equal(
      isTrialReadOnly(
        trial({ trialStatus: null, trialEndsAt: past }),
        past
      ),
      false
    );
    assert.equal(
      isTrialReadOnly(
        trial({ tier: "CREATOR", trialStatus: "EXPIRED", trialEndsAt: past }),
        past
      ),
      false
    );
    assert.equal(
      isTrialReadOnly(
        trial({
          slug: "meut-demo",
          tier: "CREATOR",
          trialStatus: "EXPIRED",
          trialEndsAt: past,
        }),
        past
      ),
      false
    );
    assert.equal(
      isTrialReadOnly(
        trial({ trialStatus: "CONVERTED", trialEndsAt: past }),
        past
      ),
      false
    );
    assert.equal(isTrialReadOnly(trial(), addDays(start, 3)), false);
  });

  it("locks an unpaid trial at the end date and when marked expired", () => {
    assert.equal(isTrialReadOnly(trial(), ends), true);
    assert.equal(
      isTrialReadOnly(trial({ trialStatus: "EXPIRED" }), addDays(start, 1)),
      true
    );
    assert.match(TRIAL_READ_ONLY_MESSAGE, /read-only/);
    assert.match(TRIAL_READ_ONLY_MESSAGE, /not been deleted/);
  });
});

describe("trial days and reminders", () => {
  it("counts days left and only schedules day 10 and day 13 before expiry", () => {
    assert.equal(trialDaysLeft(ends, start), 14);
    assert.equal(trialDaysLeft(ends, addDays(start, 10)), 4);
    assert.equal(trialDaysLeft(ends, addDays(start, 13)), 1);
    assert.equal(trialDaysLeft(ends, ends), 0);

    assert.deepEqual(dueTrialReminders(trial(), addDays(start, 9)), []);
    assert.deepEqual(dueTrialReminders(trial(), addDays(start, 10)), [10]);
    assert.deepEqual(dueTrialReminders(trial(), addDays(start, 13)), [10, 13]);
    assert.deepEqual(
      dueTrialReminders(
        trial({ trialReminder10SentAt: addDays(start, 10) }),
        addDays(start, 13)
      ),
      [13]
    );
    assert.deepEqual(dueTrialReminders(trial(), ends), []);
    assert.deepEqual(
      dueTrialReminders(trial({ trialStatus: null }), addDays(start, 13)),
      []
    );
    assert.deepEqual(
      dueTrialReminders(
        trial({ slug: "meut-demo", tier: "CREATOR" }),
        addDays(start, 13)
      ),
      []
    );
    assert.deepEqual(
      dueTrialReminders(trial({ tier: "CREATOR" }), addDays(start, 13)),
      []
    );
    assert.deepEqual(
      dueTrialReminders(trial({ trialStatus: "CONVERTED" }), addDays(start, 13)),
      []
    );
  });

  it("hides the banner for non-trials and shows it for an open or expired trial", () => {
    assert.equal(trialBannerState(trial({ trialStatus: null })), null);
    assert.equal(trialBannerState(trial({ slug: "meut-demo", tier: "CREATOR" })), null);
    assert.deepEqual(trialBannerState(trial(), addDays(start, 10)), {
      readOnly: false,
      daysLeft: 4,
    });
    assert.deepEqual(trialBannerState(trial(), ends), {
      readOnly: true,
      daysLeft: 0,
    });
  });

  it("writes a day-10 and day-13 reminder", () => {
    const day10 = trialReminderContent({
      organizationName: "Riverside Biomed",
      day: 10,
      trialEndsAt: ends,
      upgradeUrl: "https://example.test/pricing",
      now: addDays(start, 10),
    });
    assert.match(day10.subject, /4 days/);
    assert.match(day10.text, /https:\/\/example.test\/pricing/);
    const day13 = trialReminderContent({
      organizationName: "Riverside Biomed",
      day: 13,
      trialEndsAt: ends,
      upgradeUrl: "https://example.test/pricing",
      now: addDays(start, 13),
    });
    assert.match(day13.subject, /tomorrow/);
  });
});
