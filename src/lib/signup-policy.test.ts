import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import {
  clientIpFromForwarded,
  consumeSignupRateLimit,
  resetSignupRateLimits,
  signupRateLimitMessage,
  validateTrialSignup,
} from "./signup-policy";

describe("validateTrialSignup", () => {
  it("requires company, supervisor, username, email, and password", () => {
    const missing = validateTrialSignup({
      companyName: "  ",
      supervisorName: "Ada",
      username: "ada",
      email: "ada@example.com",
      password: "secret1",
    });
    assert.equal(missing.ok, false);

    const ok = validateTrialSignup({
      companyName: " Riverside Biomed ",
      supervisorName: " Ada Lovelace ",
      username: "Ada.L",
      email: "Ada@Example.com",
      password: "secret1",
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.value.username, "ada.l");
      assert.equal(ok.value.email, "ada@example.com");
      assert.equal(ok.value.companyName, "Riverside Biomed");
    }
  });

  it("rejects a short password and a bad email", () => {
    assert.equal(
      validateTrialSignup({
        companyName: "Riverside",
        supervisorName: "Ada",
        username: "ada",
        email: "ada@example.com",
        password: "short",
      }).ok,
      false
    );
    assert.equal(
      validateTrialSignup({
        companyName: "Riverside",
        supervisorName: "Ada",
        username: "ada",
        email: "not-an-email",
        password: "secret1",
      }).ok,
      false
    );
  });
});

describe("signup rate limit", () => {
  beforeEach(() => resetSignupRateLimits());

  it("reads the client IP from the first forwarded address", () => {
    assert.equal(
      clientIpFromForwarded("203.0.113.5, 10.0.0.1", null),
      "203.0.113.5"
    );
    assert.equal(clientIpFromForwarded(null, "198.51.100.8"), "198.51.100.8");
    assert.equal(clientIpFromForwarded(null, null), "unknown");
  });

  it("allows a handful of attempts per IP and then blocks", () => {
    const now = 1_000_000;
    for (let i = 0; i < 5; i += 1) {
      assert.equal(consumeSignupRateLimit("203.0.113.5", now).ok, true);
    }
    const blocked = consumeSignupRateLimit("203.0.113.5", now);
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.match(signupRateLimitMessage(blocked.retryAfterSec), /Too many signup/);
    }
    assert.equal(consumeSignupRateLimit("203.0.113.9", now).ok, true);
    assert.equal(
      consumeSignupRateLimit("203.0.113.5", now + 60 * 60 * 1000).ok,
      true
    );
  });
});
