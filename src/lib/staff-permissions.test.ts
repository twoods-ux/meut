import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ADD_PORTAL_USER_DENIED,
  NEW_CUSTOMER_PORTAL_USER,
  mayAddCustomerPortalUsers,
  mayAddStaffUsers,
  mayChangePlan,
  mayChangeUserAccess,
  mayClearSampleData,
  mayEditCustomerFacilities,
  mayEditUsers,
  mayManageBilling,
  mayReopenWorkOrders,
  mayResetPasswords,
  maySetPortalUserFlag,
  portalFlagUpdate,
  roleCanHoldPortalUserFlag,
} from "./staff-permissions";
import { parseGrantUsernames, planPortalUserGrant } from "./portal-user-grant";

const flaggedTech = { role: "TECH", canAddPortalUsers: true };
const plainTech = { role: "TECH", canAddPortalUsers: false };
const supervisor = { role: "SUPERVISOR", canAddPortalUsers: false };

describe("mayAddCustomerPortalUsers", () => {
  it("lets a flagged tech create a portal user", () => {
    assert.equal(mayAddCustomerPortalUsers(flaggedTech), true);
  });

  it("refuses an unflagged tech", () => {
    assert.equal(mayAddCustomerPortalUsers(plainTech), false);
    assert.equal(
      mayAddCustomerPortalUsers({ role: "TECH", canAddPortalUsers: null }),
      false
    );
    assert.equal(mayAddCustomerPortalUsers({ role: "TECH" }), false);
  });

  it("lets a supervisor through with the flag off", () => {
    assert.equal(mayAddCustomerPortalUsers(supervisor), true);
  });

  it("refuses a customer even when the flag is set", () => {
    assert.equal(
      mayAddCustomerPortalUsers({ role: "CUSTOMER", canAddPortalUsers: true }),
      false
    );
  });

  it("lets a flagged CREATOR add portal users and refuses an unflagged one", () => {
    assert.equal(
      mayAddCustomerPortalUsers({ role: "CREATOR", canAddPortalUsers: true }),
      true
    );
    assert.equal(
      mayAddCustomerPortalUsers({ role: "CREATOR", canAddPortalUsers: false }),
      false
    );
  });
});

describe("portal user record", () => {
  it("always creates a customer and never copies the flag", () => {
    assert.deepEqual(NEW_CUSTOMER_PORTAL_USER, {
      role: "CUSTOMER",
      canAddPortalUsers: false,
    });
    assert.equal(ADD_PORTAL_USER_DENIED.includes("supervisors"), true);
  });
});

describe("flagged tech keeps every other action supervisor-only", () => {
  it("cannot add staff, edit users, reset passwords, or manage billing", () => {
    assert.equal(mayAddStaffUsers(flaggedTech), false);
    assert.equal(mayEditUsers(flaggedTech), false);
    assert.equal(mayResetPasswords(flaggedTech), false);
    assert.equal(mayChangeUserAccess(flaggedTech), false);
    assert.equal(mayManageBilling(flaggedTech), false);
  });

  it("cannot change facilities, plans, the flag, reopen work orders, or clear sample data", () => {
    assert.equal(mayEditCustomerFacilities(flaggedTech), false);
    assert.equal(mayChangePlan(flaggedTech), false);
    assert.equal(maySetPortalUserFlag(flaggedTech), false);
    assert.equal(mayReopenWorkOrders(flaggedTech), false);
    assert.equal(mayClearSampleData(flaggedTech), false);
  });

  it("still allows those actions for a supervisor", () => {
    assert.equal(mayAddStaffUsers(supervisor), true);
    assert.equal(mayEditUsers(supervisor), true);
    assert.equal(mayResetPasswords(supervisor), true);
    assert.equal(mayManageBilling(supervisor), true);
    assert.equal(maySetPortalUserFlag(supervisor), true);
  });
});

describe("portalFlagUpdate", () => {
  it("sets the flag only for staff when the access form includes the checkbox", () => {
    assert.equal(portalFlagUpdate("TECH", "1", "on"), true);
    assert.equal(portalFlagUpdate("TECH", "1", null), false);
    assert.equal(portalFlagUpdate("SUPERVISOR", "1", "true"), true);
    assert.equal(portalFlagUpdate("TECH", null, "on"), undefined);
    assert.equal(portalFlagUpdate("CUSTOMER", "1", "on"), undefined);
    assert.equal(roleCanHoldPortalUserFlag("CUSTOMER"), false);
    assert.equal(roleCanHoldPortalUserFlag("TECH"), true);
  });
});

describe("portal user grant plan", () => {
  it("parses usernames and does nothing with an empty value", () => {
    assert.deepEqual(parseGrantUsernames(undefined), []);
    assert.deepEqual(parseGrantUsernames(""), []);
    assert.deepEqual(parseGrantUsernames("  "), []);
    assert.deepEqual(parseGrantUsernames("RB, rb other"), ["rb", "other"]);
  });

  it("plans a set, an idempotent already-set, and skips customers without touching a password", () => {
    const set = planPortalUserGrant(
      { role: "TECH", canAddPortalUsers: false },
      "rb"
    );
    assert.deepEqual(set, { username: "rb", action: "set", role: "TECH" });
    assert.equal("password" in set, false);
    assert.equal("passwordHash" in set, false);

    assert.deepEqual(
      planPortalUserGrant({ role: "TECH", canAddPortalUsers: true }, "rb"),
      { username: "rb", action: "already", role: "TECH" }
    );
    assert.deepEqual(
      planPortalUserGrant({ role: "CUSTOMER", canAddPortalUsers: false }, "pat"),
      { username: "pat", action: "not-staff", role: "CUSTOMER" }
    );
    assert.deepEqual(planPortalUserGrant(null, "missing"), {
      username: "missing",
      action: "missing",
      role: null,
    });
  });
});
