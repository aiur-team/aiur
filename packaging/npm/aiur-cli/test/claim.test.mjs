import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const engine = fileURLToPath(new URL("../libexec/aiur-engine.sh", import.meta.url));

function run(args) {
  return spawnSync("bash", ["-c", 'source "$1"; run_control_rpc() { printf "%s\\n" "$1"; }; shift; cmd_claim "$@"', "claim-test", engine, ...args], { encoding: "utf8", cwd: "/" });
}

test("claim selects the ticket project and sends the host to the daemon", () => {
  const result = run(["owner/repo#12", "--host", "pc", "--json"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /claim_ticket\(\[verb: :claim, ticket: "12", repo: "owner\/repo", host: "pc", json: true, project: Base\.decode64!/);
});

test("heartbeat and release send the claim epoch", () => {
  for (const verb of ["heartbeat", "release"]) {
    const result = run([verb, "owner/repo#12", "--host", "pc", "--epoch", "3"]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, new RegExp(`verb: :${verb}.*host: "pc", epoch: 3`));
  }
});

test("claim ack carries the message id and owning epoch", () => {
  const result = run(["ack", "owner/repo#12", "--host", "pc", "--epoch", "3", "--message-id", "8"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /verb: :ack.*host: "pc", epoch: 3, message_id: 8/);
});

test("claim resolve sends an explicit replay or dismissal", () => {
  for (const action of ["replay", "dismiss"]) {
    const result = run(["resolve", "owner/repo#12", "--host", "pc", "--epoch", "3", "--message-id", "8", "--action", action]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, new RegExp(`verb: :resolve.*epoch: 3, message_id: 8, action: :${action}`));
  }
});

test("claim refuses malformed inputs before making an RPC", () => {
  for (const args of [["owner/repo#0", "--host", "pc"], ["owner/repo#12"], ["release", "owner/repo#12", "--host", "pc"], ["owner/repo#12", "--host", 'pc"bad']]) {
    const result = run(args);
    assert.equal(result.status, 64);
    assert.equal(result.stdout, "");
  }
});
