import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

type Operation = "find" | "create" | "update";
type Review = "missing" | "changed" | "current";
type Candidate = "none" | "unselected" | "selected";
type Reason = "missing" | "different";
type Outcome =
  | "show_matches"
  | "find_required"
  | "matches_changed"
  | "target_not_matched"
  | "reason_required"
  | "create_no_match"
  | "create_with_reason"
  | "update_existing";

export function decide(operation: Operation, review: Review, candidate: Candidate, reason: Reason): Outcome {
  if (operation === "find") return "show_matches";
  if (review === "missing") return "find_required";
  if (review === "changed") return "matches_changed";
  if (operation === "update") return candidate === "selected" ? "update_existing" : "target_not_matched";
  if (candidate === "none") return "create_no_match";
  return reason === "different" ? "create_with_reason" : "reason_required";
}

function table(): Record<string, Outcome> {
  const outcomes: Record<string, Outcome> = {};
  for (const operation of ["find", "create", "update"] as const) {
    for (const review of ["missing", "changed", "current"] as const) {
      for (const candidate of ["none", "unselected", "selected"] as const) {
        for (const reason of ["missing", "different"] as const) {
          outcomes[[operation, review, candidate, reason].join("/")] = decide(operation, review, candidate, reason);
        }
      }
    }
  }
  return outcomes;
}

// Ship the policy table with the release so the BEAM can apply it without
// a separate JavaScript runtime in the daemon image.
export function policyJSON(): string {
  const creationMatch = [
    { bodyTerms: 6, bodyRatio: 0.8, files: 0, strength: 2 },
    { bodyTerms: 0, bodyRatio: 0, files: 1, strength: 1 },
  ];
  return JSON.stringify({ version: 1, outcomes: table(), creationMatch }, null, 2) + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [flag, path] = process.argv.slice(2);
  if (flag === "--check" && path) {
    if (readFileSync(path, "utf8") !== policyJSON()) {
      console.error(`Ticket intake policy is out of date. Regenerate with node scripts/ticket-intake-policy.mts > ${path}`);
      process.exitCode = 1;
    }
  } else {
    process.stdout.write(policyJSON());
  }
}
