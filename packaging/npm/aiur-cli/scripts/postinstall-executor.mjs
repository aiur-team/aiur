import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);

export function provisionExecutorReminder(env = process.env) {
  const template = JSON.parse(readFileSync(new URL("../share/executor-reminder.json", import.meta.url), "utf8"));
  process.stdout.write(template.reminder + "\n");
  const root = env.INIT_CWD;
  if (!root || env.npm_config_global === "true" || !existsSync(join(root, ".git"))) return;

  try {
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const direct = ["dependencies", "devDependencies", "optionalDependencies"].some(
      (key) => Object.hasOwn(manifest[key] ?? {}, "aiur-cli"),
    );
    if (!direct) return;

    const platform = require.resolve(`aiur-cli-${process.platform}-${process.arch}/package.json`);
    const release = join(dirname(platform), "release", "bin", "aiur");
    const result = spawnSync(
      release,
      ["eval", 'case Aiur.Init.ExecutorReminder.install(File.cwd!()) do :ok -> :ok; {:error, reason} -> IO.inspect(reason, label: "Executor reminder"); System.halt(1) end'],
      { cwd: root, stdio: "inherit", env: { ...env, RELEASE_DISTRIBUTION: "none" } },
    );
    if (result.error || result.status !== 0) throw result.error ?? new Error("release exited " + result.status);
  } catch (error) {
    process.stderr.write(`aiur: could not install Executor skill reminder. Run aiur init in the repository. ${error.message}\n`);
  }
}
