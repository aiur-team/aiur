import test from "node:test";
import assert from "node:assert/strict";
import { classify } from "../../src/priv/ticket-ledger/engine.js";

const now = Date.parse("2026-12-01T12:00:00.000Z");
const ticket = (identifier, label, updated_at) => ({ identifier, labels: label ? [label] : [], updated_at });

test("classifies stale states and reports blockers using custom owned prefixes", () => {
  const rows = classify({
    now_ms: now,
    limits: { "agent:todo": 86_400_000, "agent:error": 3_600_000 },
    owned_prefixes: ["agent", "pc"],
    tickets: [
      ticket("1", "agent:error", "2026-12-01T10:59:59.999Z"),
      { ...ticket("2", "pc:todo", "2026-11-30T11:59:59.999Z"), blocked_by: ["1"], "blockers_known?": true },
      ticket("3", null, "2026-11-30T00:00:00.000Z"),
    ],
  });

  assert.deepEqual(rows.map(({ ticket: rowTicket, reason, state_label }) => [rowTicket.identifier, reason, state_label]), [
    ["2", "blocker", "pc:todo"],
    ["1", "error", "agent:error"],
  ]);
});

test("identifies an orphaned owner prefix for operator relabeling", () => {
  const [row] = classify({
    now_ms: now,
    limits: {},
    owned_prefixes: ["agent"],
    tickets: [ticket("4", "pc:rework", "2026-12-01T11:59:00.000Z")],
  });

  assert.equal(row.reason, "orphaned_prefix");
  assert.equal(row.orphaned_label, "pc:rework");
  assert.equal(row.suggested_label, "agent:rework");
});
