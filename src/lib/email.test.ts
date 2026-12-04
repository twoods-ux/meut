import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emailConfigFromEnv } from "./email";

describe("emailConfigFromEnv", () => {
  it("is a no-op unless both the from address and the Resend key are set", () => {
    assert.equal(emailConfigFromEnv({}), null);
    assert.equal(
      emailConfigFromEnv({ EMAIL_FROM: "MEUT <noreply@example.com>" }),
      null
    );
    assert.equal(emailConfigFromEnv({ RESEND_API_KEY: "re_test" }), null);
    assert.deepEqual(
      emailConfigFromEnv({
        EMAIL_FROM: " MEUT <noreply@example.com> ",
        RESEND_API_KEY: " re_test ",
      }),
      { from: "MEUT <noreply@example.com>", apiKey: "re_test" }
    );
  });
});
