import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./host-alerts.mts", import.meta.url));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "aiur-host-alert-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const heartbeat = join(root, "heartbeat");
  const received = join(root, "received");
  const push = join(root, "push");
  writeFileSync(push, '#!/bin/sh\ncat >> "$PUSH_TEST_OUTPUT"\n', { mode: 0o700 });
  function run(command, ...args) {
    const result = spawnSync(process.execPath, ["--experimental-strip-types", script, command, "--heartbeat", heartbeat, ...args], {
      env: { ...process.env, PUSH_TEST_OUTPUT: received },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
  }
  return {
    heartbeat,
    alerts: () => readdirSync(heartbeat + ".alerts").filter((file) => file.endsWith(".json")),
    pushes: () => readFileSync(received, "utf8").trim().split("\n").map(JSON.parse),
    check: () => run("check", "--push-command", push),
    submit: (message) => run("submit", "--source", "ogm", "--id", "job-12", "--message", message),
  };
}

test("external check pushes and records one alert during each outage", (t) => {
  const { heartbeat, check, alerts, pushes } = fixture(t);
  writeFileSync(heartbeat, new Date(Date.now() - 660_000).toISOString());
  check();
  check();
  assert.equal(alerts().length, 1);
  assert.equal(pushes().length, 1);

  rmSync(heartbeat);
  check();
  assert.equal(alerts().length, 1);
  assert.equal(pushes().length, 1);

  writeFileSync(heartbeat, new Date().toISOString());
  check();
  assert.equal(pushes().length, 1);
  writeFileSync(heartbeat, new Date(Date.now() - 650_000).toISOString());
  check();
  assert.equal(alerts().length, 2);
  assert.equal(pushes().length, 2);
  assert.notEqual(pushes()[0].id, pushes()[1].id);
});

test("repeated host submissions keep the first record", (t) => {
  const { heartbeat, submit, alerts } = fixture(t);
  submit("First message");
  submit("Retry");
  assert.equal(alerts().length, 1);
  assert.equal(JSON.parse(readFileSync(join(heartbeat + ".alerts", alerts()[0]), "utf8")).message, "First message");
});
