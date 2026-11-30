import type {Definition} from "./definition.mts";

export const expedite: Definition = {
  version: 1,
  id: "expedite",
  stages: [{
    id: "implementation", lane: "fast-lane", needs: [],
    work: "Implement the focused change directly and self-review its diff. Run the required tests, build, and product verification and record the evidence.",
  }],
};

type Eligibility = {labels: string[]; full_ci: boolean; stacked?: boolean};
export type PullRequest = Eligibility & {
  head: string;
  additions: number;
  deletions: number;
  paths: string[];
  pr_labels: string[];
};

export type FastLane = {
  mode: "expedite" | "normal";
  reason?: string;
  checked_head?: string;
};

export function ineligible({labels, full_ci, stacked}: Eligibility): string | undefined {
  const names = labels.map(label => label.toLowerCase());
  if (!names.includes("fast-lane")) return "fast_lane_label_missing";
  const complexity = names.filter(label => label.startsWith("complexity:"));
  if (complexity.length !== 1 || complexity[0] !== "complexity:1") return "complexity_not_one";
  if (stacked) return "unmerged_dependencies";
  if (full_ci || riskMarker(names)) return "risk_marker";
}

function riskMarker(labels: string[]): boolean {
  return labels.some(label => /^(?:no-fast-lane|security|area:security|risk(?::|-|$)|high-risk|breaking-change|creator-facing)/i.test(label));
}

export function pullRequestRejection(pr: PullRequest | null): string | undefined {
  if (!pr || !Number.isSafeInteger(pr.additions) || !Number.isSafeInteger(pr.deletions) ||
      pr.additions < 0 || pr.deletions < 0 || !pr.paths.length) return "pull_request_evidence_unavailable";
  const reason = ineligible(pr);
  if (reason) return reason;
  if (riskMarker(pr.pr_labels)) return "risk_marker";
  if (pr.paths.length > 5 || pr.additions + pr.deletions > 150) return "diff_too_large";
  // Include old paths for renames, and treat binary patches as unsupported at the evidence boundary.
  if (pr.paths.some(path => /(?:^|\/)(?:\.[^/]+|auth|credentials?|migrations?|permissions?|releases?|security|secrets?)(?:\/|[._-]|$)/i.test(path) ||
      /(?:^|\/)(?:Cargo\.(?:toml|lock)|Dockerfile(?:\.[^/]*)?|Makefile|mix\.(?:exs|lock)|package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock)$/i.test(path))) {
    return "restricted_path";
  }
}

export function slotCap(share: number, limit: number): number {
  return share === 0 ? 0 : Math.max(1, Math.floor(share * limit));
}
