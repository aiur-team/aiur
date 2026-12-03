import { test, expect } from "bun:test";
import { useTempRoot } from "./launcher-support.mjs";
import { registry, runRemote, setupRemoteLauncher, startServer, successBody } from "./launcher-remote-support.mjs";

useTempRoot();

function run(args) {
  const server = startServer({ body: successBody() });
  try {
    const result = runRemote(setupRemoteLauncher(registry(server.url)), ["--instance", "t", ...args]);
    return { result, requests: server.requests(), stderr: String(result.stderr ?? "") };
  } finally {
    server.stop();
  }
}

test("ticket owner makes one remote request with the owner expression", () => {
  const { requests } = run(["ticket", "owner", "12", "--json"]);
  expect(requests).toHaveLength(1);
  expect(requests[0].body.expression).toBe('Aiur.AgentControlCLI.ticket_owner([ticket: "12", json: true])');
});

test("a remote ticket assign never carries force and is attributed to a non-human actor", () => {
  const { requests } = run(["ticket", "assign", "12", "--to", "nook", "--reason", "x"]);
  expect(requests).toHaveLength(1);
  const expression = requests[0].body.expression;
  expect(expression).toContain("Aiur.AgentControlCLI.ticket_assign([");
  expect(expression).toContain('as: "remote"');
  expect(expression).not.toContain("force");
});

test("ticket assign fetches peer projects and daemon key before sending the assignment", () => {
  const peer = startServer({
    name: "peer",
    body: successBody('{"projects":["alpha","beta"],"daemon_key":"daemon_peer_123"}\n__AIUR_CONTROL_EXIT__:0\n'),
  });
  const hub = startServer({ name: "hub", body: successBody() });
  try {
    const registryText = `version: 1\ninstances:\n  t:\n    url: ${hub.url}\n    token_env: AIUR_TOKEN_T\n  nook:\n    url: ${peer.url}\n    token_env: AIUR_TOKEN_T\n`;
    const result = runRemote(setupRemoteLauncher(registryText), ["--instance", "t", "ticket", "assign", "12", "--to", "nook", "--reason", "delegate"]);
    expect(result.status).toBe(0);
    const peerRequest = peer.requests().find((request) => request.body.command === "agents");
    expect(peerRequest).toBeDefined();
    expect(peerRequest.body.timeout_ms).toBe(5000);
    const assignment = hub.requests().find((request) => request.body.expression.includes("ticket_assign"));
    expect(assignment.body.expression).toContain('peer_projects: [Base.decode64!("YWxwaGE="), Base.decode64!("YmV0YQ==")]');
    expect(assignment.body.expression).toContain('peer_daemon_key: "daemon_peer_123"');
    expect(assignment.body.expression).toMatch(/peer_observed_at: Base\.decode64!\("[A-Za-z0-9+/=]+"\)/);
  } finally {
    peer.stop();
    hub.stop();
  }
});

test("--force over --instance is refused locally and sends nothing", () => {
  const { result, requests, stderr } = run(["ticket", "assign", "12", "--to", "nook", "--reason", "x", "--force"]);
  expect(result.status).toBe(64);
  expect(stderr).toContain("--force is local and human only");
  expect(requests).toHaveLength(0);
});

test("--force with --as is refused and sends nothing", () => {
  const { result, requests, stderr } = run(["ticket", "assign", "12", "--to", "nook", "--reason", "x", "--force", "--as", "e1"]);
  expect(result.status).toBe(64);
  expect(stderr).toContain("--force is local and human only");
  expect(requests).toHaveLength(0);
});

test("ticket assign refuses missing --to and an empty reason", () => {
  for (const args of [["ticket", "assign", "12", "--reason", "x"], ["ticket", "assign", "12", "--to", "nook", "--reason", " "], ["ticket", "assign", "abc", "--to", "nook", "--reason", "x"]]) {
    const { result, requests } = run(args);
    expect(result.status).toBe(64);
    expect(requests).toHaveLength(0);
  }
});
