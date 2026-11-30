import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, linkSync, unlinkSync, renameSync, openSync, closeSync, fsyncSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

type Alert = { source: string; id: string; message: string; observed_at: string };
type Outage = { heartbeat: string | null; alert: Alert; pushed: boolean };

function read(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function syncDirectory(path: string) {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function publishFile(dir: string, name: string, value: object, replace = false) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temporary = join(dir, `.${randomUUID()}.tmp`);
  const destination = join(dir, name);
  writeFileSync(temporary, JSON.stringify(value) + "\n", { mode: 0o600, flag: "wx", flush: true });
  try {
    if (replace) renameSync(temporary, destination);
    else linkSync(temporary, destination);
    syncDirectory(dir);
  } catch (error) {
    if (replace || (error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

function submit(dir: string, alert: Alert) {
  if (!/^[\w.-]{1,80}$/.test(alert.source) || !/^[\w.-]{1,128}$/.test(alert.id)) {
    throw new Error("source and id must be short identifiers using letters, digits, dots, underscores or hyphens");
  }
  if (!alert.message.trim() || Buffer.byteLength(alert.message) > 2048) {
    throw new Error("message must contain 1–2048 UTF-8 bytes");
  }
  const digest = createHash("sha256").update(JSON.stringify([alert.source, alert.id])).digest("hex");
  const name = digest + ".json";
  if (!existsSync(join(dir, "delivered", name))) publishFile(dir, name, alert);
}

function check(path: string, staleSeconds: number, push: string) {
  const now = Date.now();
  const raw = read(path)?.trim() ?? null;
  const heartbeat = raw && Number.isFinite(Date.parse(raw)) ? raw : null;
  const dir = path + ".alerts";
  const state = read(join(dir, "outage"));
  const previous: Outage | null = state === null ? null : JSON.parse(state);
  if (previous && !previous.pushed) deliver(dir, previous, push);
  if (heartbeat && now - Date.parse(heartbeat) < staleSeconds * 1000) {
    if (previous) unlinkSync(join(dir, "outage"));
    return;
  }
  if (previous && (!heartbeat || previous.heartbeat === heartbeat)) return;
  const alert = {
    source: "daemon-watchdog",
    id: randomUUID(),
    message: heartbeat ? `Aiur heartbeat stale since ${heartbeat} (${path}).` : `Aiur heartbeat missing or invalid (${path}).`,
    observed_at: new Date(now).toISOString(),
  };
  const outage = { heartbeat, alert, pushed: false };
  publishFile(dir, "outage", outage, true);
  deliver(dir, outage, push);
}

function deliver(dir: string, outage: Outage, push: string) {
  submit(dir, outage.alert);
  const result = spawnSync(push, [], { input: JSON.stringify(outage.alert) + "\n", timeout: 15_000, stdio: ["pipe", "inherit", "inherit"] });
  if (result.status !== 0) throw new Error("push delivery failed", { cause: result.error });
  publishFile(dir, "outage", { ...outage, pushed: true }, true);
}

const [command, ...args] = process.argv.slice(2);
const { values } = parseArgs({
  args,
  options: {
    heartbeat: { type: "string" },
    "stale-seconds": { type: "string", default: "600" },
    "push-command": { type: "string" },
    source: { type: "string" },
    id: { type: "string" },
    message: { type: "string" },
  },
});
if (!values.heartbeat) throw new Error("--heartbeat is required");
if (command === "submit" && values.source && values.id && values.message) {
  submit(values.heartbeat + ".alerts", { source: values.source, id: values.id, message: values.message, observed_at: new Date().toISOString() });
} else if (command === "check" && values["push-command"]) {
  const staleSeconds = Number(values["stale-seconds"]);
  if (!Number.isSafeInteger(staleSeconds) || staleSeconds <= 0) throw new Error("--stale-seconds must be a positive integer");
  check(values.heartbeat, staleSeconds, values["push-command"]);
} else {
  throw new Error("use submit --heartbeat PATH --source SOURCE --id ID --message TEXT or check --heartbeat PATH --push-command PROGRAM");
}
