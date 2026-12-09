import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTestFile } from "./test-files";

async function withTestFile(code: string, run: (file: string) => Promise<boolean>) {
  const dir = mkdtempSync(join(tmpdir(), "aiur-cli-runner-"));
  try {
    const file = join(dir, "fixture.test.mjs");
    writeFileSync(file, code);
    return await run(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the test file and its child inherit the address-space limit", async () => {
  const passed = await withTestFile(`
    import { expect, test } from "bun:test";
    import { execFileSync } from "node:child_process";
    test("inherited limit", () => {
      const limit = execFileSync("bash", ["-c", "ulimit -Hv"], { encoding: "utf8" });
      expect(Number(limit)).toBe(3145728);
    });
  `, runTestFile);
  expect(passed).toBe(true);
});

test("the runner fails a file blocked in a synchronous subprocess", async () => {
  const passed = await withTestFile(`
    import { test } from "bun:test";
    import { execFileSync } from "node:child_process";
    test("blocked test", () => execFileSync("sleep", ["2"]));
  `, (file) => runTestFile(file, 500));
  expect(passed).toBe(false);
});
