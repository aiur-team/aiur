import { test, expect } from "bun:test";
import { chmodSync, writeFileSync } from "node:fs";
import path from "node:path";
import { root, useTempRoot } from "./launcher-support.mjs";
import { runControl } from "./launcher-control-support.mjs";

useTempRoot();

test("runControl bounds launcher time and captured output", () => {
  const flood = path.join(root, "launcher-flood");
  writeFileSync(flood, "#!/usr/bin/env node\nprocess.stdout.write('x'.repeat(256 * 1024));\n");
  chmodSync(flood, 0o755);
  expect(runControl(flood, root, {}, []).error?.code).toBe("ENOBUFS");

  const stall = path.join(root, "launcher-stall");
  writeFileSync(stall, "#!/usr/bin/env node\nsetTimeout(() => {}, 7000);\n");
  chmodSync(stall, 0o755);
  expect(runControl(stall, root, {}, []).error?.code).toBe("ETIMEDOUT");
}, 15_000);
