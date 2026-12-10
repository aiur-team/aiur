import { spawn } from "node:child_process";
import { resolve } from "node:path";

const memoryKiB = 3 * 1024 * 1024;
const deadlineMs = 120_000;

export function runTestFile(file: string, timeoutMs = deadlineMs): Promise<boolean> {
  console.error(`\n=== ${file} ===`);
  return new Promise((done) => {
    const child = spawn(
      "bash",
      ["-c", 'ulimit -v "$1" || exit 125; shift; exec "$@"', "test-limit",
        String(memoryKiB), process.execPath, "test", resolve(file)],
      { detached: true, stdio: ["ignore", "inherit", "inherit"] },
    );

    const killGroup = () => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    };
    const interrupt = () => {
      killGroup();
      process.exit(130);
    };
    const signals = ["SIGHUP", "SIGINT", "SIGTERM"] as const;
    for (const signal of signals) process.once(signal, interrupt);

    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      console.error(`${file}: exceeded ${timeoutMs / 1000}s wall time`);
      killGroup();
    }, timeoutMs);

    child.once("error", (error) => console.error(`${file}: ${error.message}`));
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      for (const signal of signals) process.removeListener(signal, interrupt);
      killGroup();
      if (signal && !expired) console.error(`${file}: terminated by ${signal}`);
      done(code === 0 && !expired);
    });
  });
}

if (import.meta.main) {
  const requested = process.argv.slice(2);
  if (requested.some((file) => !/\.test\.[cm]?[jt]s$/.test(file))) {
    console.error("Usage: npm test -- [test/file.test.mjs ...]");
    process.exit(2);
  }
  const suite = new Bun.Glob("{test,scripts}/**/*.test.{js,mjs,cjs,ts,mts,cts}");
  const files = requested.length > 0 ? requested : [...suite.scanSync()].sort();
  if (files.length === 0) throw new Error("No CLI test files found");

  for (const file of files) {
    if (!(await runTestFile(file))) process.exitCode = 1;
  }
}
