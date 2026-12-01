import { readFileSync } from "node:fs";
import { classify } from "../../src/priv/ticket-ledger/engine.js";

try {
  const request = JSON.parse(readFileSync(process.argv[2], "utf8"));
  process.stdout.write(JSON.stringify(classify(request)));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
