import { spawn } from "node:child_process";

const [cwd, command] = process.argv.slice(2);
const child = spawn("sh", ["-c", command], { cwd, stdio: ["ignore", "ignore", "pipe"] });
let stderr = "";
let failed = false;
child.stderr.setEncoding("utf8");
child.stderr.on("data", (chunk: string) => { stderr += chunk; });
child.on("error", (error: Error) => {
  failed = true;
  process.stdout.write(JSON.stringify({ kind: "unavailable", reason: error.message }));
});
child.on("close", (code: number | null) => {
  if (failed) return;
  const missing = code === 127 && /(?:^|\n)(?:[^\n]*\/)?(?:ba|da|a|z)?sh: (?:(?:line )?\d+: )?[^\n]+: (?:command )?not found(?:\n|$)/.test(stderr);
  const kind = code === 0 ? "allow" : missing ? "unavailable" : "hold";
  process.stdout.write(JSON.stringify({ kind, reason: stderr.trim() }));
});
