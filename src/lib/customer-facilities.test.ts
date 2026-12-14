import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countEquipmentForFacilities,
  customerCanOpenRecord,
  customerFacilitiesEquipmentWhere,
  customerFacilityEquipmentWhere,
  customerFacilityIdsFromAssignments,
  customerScopeLabel,
  facilityLinksForRole,
  formatFacilityList,
  selectPortalFacilities,
} from "./customer-facilities";

const assigned = [
  { id: "f1", hospId: "H1", name: "Facility A" },
  { id: "f2", hospId: "H2", name: "Facility B" },
  { id: "f3", hospId: "H3", name: "Facility C" },
  { id: "f4", hospId: "H4", name: "Facility D" },
  { id: "f5", hospId: "H5", name: "Facility E" },
  { id: "f6", hospId: "H6", name: "Facility F" },
];
const seventh = { id: "f7", hospId: "H7", name: "Facility G" };

const inventory = [
  ...assigned.map((facility) => ({
    id: `eq-${facility.id}`,
    hospitalId: facility.id,
    hospId: facility.hospId,
  })),
  { id: "legacy-3", hospitalId: null, hospId: "H3" },
  { id: "seventh-eq", hospitalId: seventh.id, hospId: seventh.hospId },
];

describe("single-facility customers", () => {
  const only = assigned[0];

  it("builds the same equipment where clause as the original one-hospital scope", () => {
    assert.deepEqual(customerFacilityEquipmentWhere("org-1", only), {
      organizationId: "org-1",
      OR: [{ hospitalId: "f1" }, { hospId: "H1" }],
    });
    assert.deepEqual(
      customerFacilityEquipmentWhere("org-1", only, { id: "eq-f1" }),
      {
        organizationId: "org-1",
        AND: [{ OR: [{ hospitalId: "f1" }, { hospId: "H1" }] }, { id: "eq-f1" }],
      }
    );
  });

  it("sees only that facility, including a legacy hospId row, and not the other six", () => {
    assert.equal(countEquipmentForFacilities(inventory, [only]), 1);
    assert.equal(
      countEquipmentForFacilities(
        [{ hospitalId: null, hospId: "H1" }],
        [only]
      ),
      1
    );
    assert.equal(customerCanOpenRecord(inventory[1], [only]), false);
    assert.equal(
      customerCanOpenRecord(
        { hospitalId: seventh.id, hospId: seventh.hospId },
        [only]
      ),
      false
    );
  });

  it("keeps the header as the facility name", () => {
    assert.equal(customerScopeLabel([only]), "Facility A");
  });

  it("uses hospitalId when no join rows exist yet", () => {
    assert.deepEqual(
      customerFacilityIdsFromAssignments("CUSTOMER", [], "f1"),
      ["f1"]
    );
    assert.deepEqual(customerFacilityIdsFromAssignments("CUSTOMER", [], null), []);
    assert.deepEqual(customerFacilityIdsFromAssignments("TECH", ["f1"], "f1"), []);
  });
});

describe("six-facility customers", () => {
  it("combines every assigned facility and the legacy code match", () => {
    assert.equal(countEquipmentForFacilities(inventory, assigned), 7);
    const where = customerFacilitiesEquipmentWhere("org-1", assigned);
    const or = where.OR as unknown[];
    assert.equal(or.length, 12);
    assert.equal(customerScopeLabel(assigned), "All my facilities (6)");
    assert.equal(
      formatFacilityList(assigned.map((facility) => facility.name)),
      "Facility A +5"
    );
  });

  it("never includes a seventh unassigned facility", () => {
    assert.equal(
      customerCanOpenRecord(
        { hospitalId: seventh.id, hospId: seventh.hospId },
        assigned
      ),
      false
    );
    assert.equal(countEquipmentForFacilities([inventory[7]], assigned), 0);
    const selection = selectPortalFacilities([...assigned, seventh].slice(0, 6), "f7");
    assert.equal(selection.refused, true);
    assert.deepEqual(selection.facilities, []);
    const blocked = customerFacilitiesEquipmentWhere("org-1", selection.facilities, {
      id: "seventh-eq",
    });
    assert.deepEqual(blocked, {
      organizationId: "org-1",
      AND: [{ id: { in: ["__no_facility__"] } }, { id: "seventh-eq" }],
    });
  });

  it("refuses a direct id that belongs to another facility", () => {
    const detailWhere = customerFacilitiesEquipmentWhere("org-1", assigned, {
      id: "seventh-eq",
    });
    assert.equal(customerCanOpenRecord(inventory[7], assigned), false);
    const or = (detailWhere.AND as { OR?: { hospitalId?: string; hospId?: string }[] }[])[0]
      .OR;
    assert.ok(or);
    assert.equal(
      or.some((clause) => clause.hospitalId === "f7" || clause.hospId === "H7"),
      false
    );
    assert.equal(customerCanOpenRecord(inventory[0], assigned), true);
    assert.equal(
      customerCanOpenRecord({ hospitalId: null, hospId: "H3" }, assigned),
      true
    );
  });

  it("lets join rows replace the single hospitalId fallback", () => {
    assert.deepEqual(
      customerFacilityIdsFromAssignments(
        "CUSTOMER",
        assigned.map((facility) => facility.id),
        "f7"
      ),
      ["f1", "f2", "f3", "f4", "f5", "f6"]
    );
  });

  it("drops facility links when the role leaves CUSTOMER", () => {
    assert.deepEqual(
      facilityLinksForRole(
        "TECH",
        assigned.map((facility) => facility.id)
      ),
      { hospitalId: null, facilityIds: [] }
    );
    assert.deepEqual(
      facilityLinksForRole("CUSTOMER", ["f2", "f2", " f1 "]),
      { hospitalId: "f2", facilityIds: ["f2", "f1"] }
    );
  });
});
