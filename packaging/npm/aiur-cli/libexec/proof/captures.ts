import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { record, text } from "./checks.ts";
import { exportTranscripts, fetchOwnershipHistory, ndjson } from "./live-ownership.ts";

// The existing MPG-109 rows exporter emits ticket, gateway, start, end TSV.
function transcriptRows(directory: string, files: unknown) {
  if (!Array.isArray(files) || files.length !== 2) throw new Error("expected two gateway exports");
  return files.flatMap((file) => readFileSync(resolve(directory, text(file)), "utf8")
    .trim().split("\n").filter(Boolean).map((line) => {
      const [ticket, gateway, start, end, extra] = line.split("\t");
      if (!ticket || !gateway || !start || !end || extra !== undefined) throw new Error("invalid TSV row");
      return { ticket, gateway, start, end };
    }));
}

function expand(input: unknown, directory: string, repo: string): unknown {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return input;
  const result = { ...record(input) };
  try {
    if (Object.hasOwn(result, "workspaceRoots")) {
      result.runs = exportTranscripts(result.workspaceRoots, directory, result.start, result.end, result.probeTickets);
      result.owners = fetchOwnershipHistory(repo, result.runs);
      return result;
    }
    if (Object.hasOwn(result, "rowsFiles")) result.runs = transcriptRows(directory, result.rowsFiles);
    if (Object.hasOwn(result, "ownersFile")) {
      const source = readFileSync(resolve(directory, text(result.ownersFile)), "utf8");
      result.owners = ndjson(source);
    }
  } catch {
    return null; // An unreadable export cannot be replaced by an empty, passing result.
  }
  return result;
}

function recordOrEmpty(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? record(value) : {};
}

export function expandRunbookCaptures(captures: ReturnType<typeof record>, captureFile: string, repo: string) {
  const directory = dirname(resolve(captureFile));
  const result = Object.fromEntries(Object.entries(captures).map(([id, value]) => [id, expand(value, directory, repo)]));
  if (result.A5 && typeof result.A5 === "object" && !Array.isArray(result.A5)) {
    result.A5 = Object.fromEntries(Object.entries(record(result.A5)).map(([id, value]) => [id, expand(value, directory, repo)]));
  }
  if (recordOrEmpty(result.R1).workspaceRoots !== undefined) {
    const soak = record(result.R1);
    if (result.R4 === undefined) result.R4 = { runs: soak.runs };
    if (result.R1b !== undefined) {
      const claims = recordOrEmpty(result.R1b);
      if (claims.owners === undefined) result.R1b = { ...claims, owners: soak.owners };
    }
  }
  return result;
}
