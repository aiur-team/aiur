import { spawnSync } from "node:child_process";
import { record } from "./checks.ts";

export type Command = ReturnType<typeof run>;
export type Cli = (args: string[], env?: NodeJS.ProcessEnv) => Command;

export function run(command: string, args: string[], env?: NodeJS.ProcessEnv, timeout = 30_000) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    env: env ? { ...process.env, ...env } : undefined,
    maxBuffer: 16 * 1024 * 1024,
    timeout,
  });
  return { exit: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

export function output(result: Command) {
  if (result.exit !== 0) throw new Error("command failed");
  return result.stdout;
}

export function json(result: Command) {
  return record(JSON.parse(output(result)));
}
