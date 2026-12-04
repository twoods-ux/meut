import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  idsNotReferenced,
  samplePortalEmail,
  samplePortalUsername,
  sampleScope,
} from "./sample-data-plan";

describe("sample data scope", () => {
  it("only matches seeded rows in one organization", () => {
    assert.deepEqual(sampleScope("org_123"), {
      organizationId: "org_123",
      isSample: true,
    });
    assert.throws(() => sampleScope("  "), /organizationId is required/);
  });

  it("keeps a seeded record that real data still references", () => {
    assert.deepEqual(
      idsNotReferenced(["eq1", "eq2", "eq3"], ["eq2", null]),
      ["eq1", "eq3"]
    );
    assert.deepEqual(idsNotReferenced(["h1"], []), ["h1"]);
  });

  it("builds a unique fake portal login from the org slug", () => {
    assert.equal(samplePortalUsername("riverside-biomed"), "sample.riverside-biomed");
    assert.equal(
      samplePortalEmail("riverside-biomed"),
      "sample+riverside-biomed@example.invalid"
    );
    assert.equal(samplePortalUsername("meut-demo"), "sample.meut-demo");
  });
});
