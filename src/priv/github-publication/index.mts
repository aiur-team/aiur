import { execFileSync } from "node:child_process";
import { unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

type PublishRequest = {
  workspace: string;
  staging: string;
  branch: string;
  base_sha: string;
  authorized_base_sha?: string;
  base_ref: string;
  repo_url: string;
  git_env: [string, string][];
  git_path?: string;
  commit_sha?: string;
  format_patch?: string;
};

const shaPattern: RegExp = /^[0-9a-f]{40}$/i;
let gitExecutable = "git";

function git(directory: string, args: string[], env: Record<string, string | undefined>): string {
  try {
    return execFileSync(gitExecutable, ["-C", directory, ...args], {
      encoding: "utf8", timeout: 120_000, maxBuffer: 8_000_000,
      stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env },
    });
  } catch (error) {
    const failure = error && typeof error === "object" ? error : {};
    if (failure.code === "ETIMEDOUT") throw new Error("publication_git_timeout");
    throw new Error("publication_git_failed");
  }
}

function verifyCommit(request: PublishRequest): string {
  if (request.commit_sha) {
    const branch = git(request.workspace, ["branch", "--show-current"], {}).trim();
    if (branch !== request.branch) throw new Error("workspace_branch_mismatch");
    const current = git(request.workspace, ["rev-parse", "HEAD"], {}).trim();
    if (current !== request.commit_sha.toLowerCase()) throw new Error("workspace_commit_mismatch");
    const bundle = join(request.staging, "worker.bundle");
    git(request.workspace, ["bundle", "create", bundle, "HEAD"], {});
    git(request.staging, ["fetch", "--no-tags", bundle, current], {});
    git(request.staging, ["update-ref", "refs/heads/publication", current], {});
    return git(request.staging, ["rev-parse", "refs/heads/publication^{commit}"], {}).trim();
  }
  if (typeof request.format_patch === "string") {
    const path = join(request.staging, "worker.patch");
    try {
      // A fresh staging repository has no user config. Give `git am` Aiur's
      // documented fallback identity when the daemon has no explicit git
      // committer settings in its environment.
      git(request.staging, ["config", "user.name", "Aiur Agent"], {});
      git(request.staging, ["config", "user.email", "aiur-agent@users.noreply.github.com"], {});
      writeFileSync(path, request.format_patch, { mode: 0o600, flag: "wx" });
      git(request.staging, ["am", "--3way", "--committer-date-is-author-date", path], {});
      return git(request.staging, ["rev-parse", "HEAD"], {}).trim();
    } finally {
      try { unlinkSync(path); } catch { /* cleanup is best effort */ }
    }
  }
  throw new Error("source_unavailable");
}

function publish(request: PublishRequest): string {
  gitExecutable = request.git_path ?? "git";
  if (!shaPattern.test(request.base_sha)) throw new Error("base_commit_unavailable");
  if (Boolean(request.commit_sha) === (typeof request.format_patch === "string")) throw new Error("source_unavailable");
  const auth = Object.fromEntries(request.git_env);
  git(request.staging, ["init"], {});
  git(request.staging, ["config", "core.hooksPath", "/dev/null"], {});
  git(request.staging, ["remote", "add", "origin", request.repo_url], {});
  git(request.staging, ["fetch", "--no-tags", "origin", request.base_ref], auth);
  const fetchedBase = git(request.staging, ["rev-parse", "FETCH_HEAD"], {}).trim();
  if (fetchedBase !== request.base_sha.toLowerCase()) {
    throw new Error("base_commit_changed");
  }
  try {
    git(request.staging, ["merge-base", "--is-ancestor", request.authorized_base_sha ?? request.base_sha, "FETCH_HEAD"], {});
  } catch {
    throw new Error("base_commit_unavailable");
  }
  git(request.staging, ["checkout", "-b", request.branch, request.base_sha], {});
  const head = verifyCommit(request);
  if (!shaPattern.test(head)) throw new Error("publication_commit_unavailable");
  try {
    git(request.staging, ["merge-base", "--is-ancestor", request.base_sha, head], {});
  } catch {
    throw new Error("commit_not_based_on_authorized_base");
  }
  const targetRef = `refs/heads/${request.branch}`;
  const [remoteHead] = git(request.staging, ["ls-remote", "origin", targetRef], auth).trim().split(/\s+/);
  if (remoteHead === head) return head;
  const push = ["push", "--no-verify"];
  if (remoteHead) push.push(`--force-with-lease=${targetRef}:${remoteHead}`);
  push.push("origin", `${head}:${targetRef}`);
  try {
    git(request.staging, push, auth);
  } catch (pushError) {
    try {
      const [remoteHead] = git(request.staging, ["ls-remote", "origin", `refs/heads/${request.branch}`], auth)
        .trim()
        .split(/\s+/);
      if (remoteHead === head) return head;
    } catch {
      // Preserve the push failure when the remote state cannot be confirmed.
    }

    throw pushError;
  }

  return head;
}

const input = createInterface({ input: process.stdin });
for await (const line of input) {
  input.close();
  try {
    process.stdout.write(JSON.stringify({ head_sha: publish(JSON.parse(line) as PublishRequest) }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "publication_git_failed";
    const allowed = new Set([
      "base_commit_unavailable", "base_commit_changed", "commit_not_based_on_authorized_base", "publication_commit_unavailable",
      "publication_git_failed", "publication_git_timeout", "source_unavailable", "workspace_branch_mismatch",
      "workspace_commit_mismatch",
    ]);
    const reason = allowed.has(message) ? message : "publication_git_failed";
    process.stdout.write(JSON.stringify({ error: reason }));
    process.exitCode = 1;
  }
  break;
}
