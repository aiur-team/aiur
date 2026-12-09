import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { command, record, rows, text } from "./checks.ts";
import { json, output, run, type Cli, type Command } from "./commands.ts";

export const protectedInstance = "5c1b32aea9";

function peerSettings(launcher: string, peer: string) {
  const registry = join(homedir(), ".aiur", "remote-instances.yaml");
  const settings = output(run("awk", [
    "-f", join(dirname(launcher), "engine/registry.awk"), "-v", `target=${peer}`, registry,
  ]));
  return new Map(settings.trimEnd().split("\n").map((line) => {
    const tab = line.indexOf("\t");
    return [line.slice(0, tab), line.slice(tab + 1)];
  }));
}

function withRegistry<T>(settings: Map<string, string>, peer: string, probe: (env: NodeJS.ProcessEnv) => T) {
  const scratch = mkdtempSync(join(tmpdir(), "aiur-proof-registry-"));
  try {
    const file = join(scratch, "registry.yaml");
    // An unquoted value may be reinterpreted by the registry reader.
    const fields = [...settings].map(([key, value]) => {
      if (/["\\\r\n]/.test(value)) throw new Error("unsupported registry scalar");
      return `    ${key}: "${value}"`;
    });
    writeFileSync(file, ["version: 1", "instances:", `  ${peer}:`, ...fields, ""].join("\n"), { mode: 0o600 });
    return probe({ AIUR_PROOF_REGISTRY_FILE: file, AIUR_REMOTE_STATE_DIR: scratch });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export function liveOwnership(cli: Cli, peer: string) {
  return verdict("R0-live", "Both live daemons report the same build commit.", () => {
    const local = record(json(cli(["status", "--json"])).build);
    const remote = record(json(cli(["--gateway", peer, "status", "--json"])).build);
    return text(local.commit) === text(remote.commit);
  });
}

function verdict(id: string, detail: string, probe: () => boolean) {
  try {
    return { id, detail, pass: probe() };
  } catch {
    return { id, detail: `${detail} Probe could not complete.`, pass: false };
  }
}

function registeredPeer(cli: Cli, peer: string) {
  const snapshots = [
    json(cli(["gateway", "status", peer, "--json"])),
    json(cli(["gateway", "list", "--json"])),
  ];
  const gateways = snapshots.map((snapshot) =>
    record(rows(snapshot.gateways).find((row) => row.gateway === peer)));
  return gateways.every((row) => row.registered === true && row.connectivity === "online") &&
    text(gateways[0].gateway_id) === text(gateways[1].gateway_id);
}

function verifyPin(cli: Cli, launcher: string, peer: string) {
  const settings = peerSettings(launcher, peer);
  const id = text(settings.get("gateway_id"));
  if (!/^[a-z2-7]{26}$/.test(id)) return false;
  const args = ["--gateway", peer, "status", "--json"];
  json(cli(args));
  const wrongPin = id === "a".repeat(26) ? "b".repeat(26) : "a".repeat(26);
  settings.set("gateway_id", wrongPin);
  const mismatch = withRegistry(settings, peer, (env) => cli(args, env));
  return command(mismatch, 77, "gateway identity mismatch") && mismatch.stdout.trim() === "";
}

function unreachableWrite(cli: Cli) {
  // Port zero cannot be a listening TCP port. Use a synthetic credential and
  // bypass proxies so this pause can never go to an enrolled gateway.
  const settings = new Map([["url", "http://127.0.0.1:0"], ["token_env", "AIUR_TOKEN_PROOF_UNUSED"]]);
  const start = performance.now();
  const result = withRegistry(settings, "proof-unreachable", (env) => cli(
    ["--instance", "proof-unreachable", "pause"],
    { ...env, AIUR_TOKEN_PROOF_UNUSED: "proof-transport-only", NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" },
  ));
  return command(result, 69, "could not reach remote instance") && performance.now() - start < 10_000;
}

function statusFacts(value: Command) {
  const status = json(value);
  const build = text(record(status.build).commit);
  return { build, projects: rows(status.projects).map(({ id, repo }) => ({ id, repo })) };
}

function selectors(cli: Cli, launcher: string, peer: string) {
  const settings = peerSettings(launcher, peer);
  const instance = ["--instance", peer, "status", "--json"];
  const gateway = statusFacts(cli(["--gateway", peer, "status", "--json"]));
  const byInstance = statusFacts(cli(instance));
  const mixed = cli(["--instance", peer, "--gateway", peer, "status"]);
  const label = settings.get("label");
  if (label && !isDeepStrictEqual(gateway, statusFacts(cli(["--gateway", label, "status", "--json"])))) return false;
  settings.delete("gateway_id");
  const legacy = withRegistry(settings, peer, (env) => statusFacts(cli(instance, env)));
  return isDeepStrictEqual(gateway, byInstance) && isDeepStrictEqual(gateway, legacy) &&
    command(mixed, 64, "use one of --gateway or --instance");
}

export function liveGateways(cli: Cli, launcher: string, peer: string) {
  return [
    verdict("G1-live", "Gateway status and list agree on the registered online peer.", () => registeredPeer(cli, peer)),
    verdict("G3-live", "The live peer answers its configured pin and an isolated wrong pin is refused.", () => verifyPin(cli, launcher, peer)),
    verdict("G7-live", "A pause aimed at an unreachable loopback endpoint exits promptly.", () => unreachableWrite(cli)),
    verdict("G9-live", "Gateway and instance selectors agree, including a legacy record, and mixed selectors fail.", () => selectors(cli, launcher, peer)),
  ];
}

export function grantCommand(cli: Cli, root: string, step: string, peer: string, instance: string) {
  const categories = step === "G4" ? "agents" : "message,executor,agents,tickets,config";
  const user = process.env.USER || userInfo().username;
  // An explicit root also disables the control client's fallback to another
  // recorded daemon when the selected node is unavailable.
  const result = cli(["gateway", "grant", peer, categories], {
    AIUR_REPO_ROOT: root,
    AIUR_INSTANCE_KEY: instance,
    AIUR_RELEASE_NODE: `aiur-${user}-${instance}@127.0.0.1`,
  });
  const pending = result.exit === 0 && /Decision dec_\S+ is open\./.test(result.stdout);
  const alreadyGranted = result.exit === 0 && result.stdout.includes("already holds that grant");
  return {
    id: `${step}-confirmation`,
    pass: alreadyGranted,
    detail: pending ? "Native grant Command opened. Sign in on the selected receiving daemon and confirm it." :
      alreadyGranted ? "The selected daemon already granted those permissions to the peer." :
        "The selected receiving daemon could not open the native grant Command.",
  };
}
