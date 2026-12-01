import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decide, policyJSON } from "./ticket-intake-policy.mts";

test("a create with no candidates still requires a find", () => {
  assert.equal(decide("create", "missing", "none", "missing"), "find_required");
  assert.equal(decide("create", "current", "none", "missing"), "create_no_match");
});

test("a reviewed match requires a reason to create distinct work", () => {
  assert.equal(decide("create", "current", "unselected", "missing"), "reason_required");
  assert.equal(decide("create", "current", "unselected", "different"), "create_with_reason");
});

test("an update accepts only a current, selected match", () => {
  assert.equal(decide("update", "changed", "selected", "missing"), "matches_changed");
  assert.equal(decide("update", "current", "unselected", "missing"), "target_not_matched");
  assert.equal(decide("update", "current", "selected", "missing"), "update_existing");
});

test("the released table matches the TypeScript policy", () => {
  const snapshot = readFileSync(new URL("../src/priv/ticket_intake_policy.json", import.meta.url), "utf8");
  assert.equal(snapshot, policyJSON());
});
