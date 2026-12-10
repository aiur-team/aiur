// @ts-check
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");

const stat = (/** @type {string} */ file) => {
  try {
    return fs.lstatSync(file, { bigint: true });
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT") return null;
    throw error;
  }
};

/** @param {string} root @param {string} child */
const inside = (root, child) => child.startsWith(root.endsWith(path.sep) ? root : root + path.sep);

/** @param {string} directory */
function requireDirectory(directory) {
  const info = stat(directory);
  if (!info?.isDirectory()) throw new Error(`Expected a real directory: ${directory}`);
  return info;
}

/** @param {string} relative */
function relativeParts(relative) {
  const parts = relative.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || part.includes("\0"))) {
    throw new Error("Invalid workspace-relative path");
  }
  return parts;
}

/** Resolve a leaf without traversing symlinks below root.
 * @param {string} root @param {string} relative @param {boolean} [createParents]
 */
function leaf(root, relative, createParents = false) {
  let parent = root;
  const parts = relativeParts(relative);
  for (const component of parts.slice(0, -1)) {
    parent = path.join(parent, component);
    let info = stat(parent);
    if (!info && createParents) {
      fs.mkdirSync(parent);
      info = stat(parent);
    }
    if (!info?.isDirectory()) throw new Error(`Invalid workspace parent: ${parent}`);
  }
  return path.join(parent, parts[parts.length - 1]);
}

/** @param {string} directory @param {boolean} create */
function privateDirectory(directory, create) {
  if (!stat(directory) && create) fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const info = stat(directory);
  if (!info) return false;
  if (!info.isDirectory() || info.uid !== BigInt(process.getuid?.() ?? -1) || (info.mode & 0o022n) !== 0n) {
    throw new Error(`Trash requires an owner-controlled directory: ${directory}`);
  }
  return true;
}

/** @param {Request} request */
function installLinks(request) {
  const workspace = fs.realpathSync(request.workspace);
  const parent = fs.realpathSync(request.parent);
  const links = /** @type {Array<[string, string]>} */ (Object.entries(request.paths));
  for (const [relative, target] of links) {
    const canonical = fs.realpathSync(target);
    if (!fs.statSync(canonical).isDirectory() || parent === canonical ||
        inside(parent, canonical) || inside(canonical, workspace)) {
      throw new Error(`Persistent target must be a directory outside the workspace: ${target}`);
    }
    fs.accessSync(canonical, fs.constants.W_OK | fs.constants.X_OK);
    const destination = leaf(workspace, relative, true);
    const existing = stat(destination);
    if (!existing) fs.symlinkSync(canonical, destination, "dir");
    else if (!existing.isSymbolicLink() || fs.realpathSync(destination) !== canonical) {
      throw new Error(`Persistent link would replace existing content: ${relative}`);
    }
  }
}

/** Match du's allocated-block accounting and deduplicate hard links across entries.
 * @param {string} root @param {Set<string>} seen @param {bigint} [device]
 * @param {number} [cutoff] @param {Map<string, number>} [links] @param {boolean} [reclaiming]
 */
function allocated(root, seen, device = undefined, cutoff = Infinity, links = undefined, reclaiming = false) {
  let bytes = 0n;
  const pending = [root];
  while (pending.length) {
    const file = /** @type {string} */ (pending.pop());
    const info = stat(file);
    if (!info) continue;
    if (Number(info.mtimeMs) > cutoff) return -1n;
    device ??= info.dev;
    if (info.dev !== device) throw new Error(`Mounted filesystem in checkout: ${file}`);
    if (!info.isDirectory()) {
      const key = `${info.dev}:${info.ino}`;
      if (reclaiming && links?.has(key)) {
        const remaining = (links.get(key) ?? 1) - 1;
        links.set(key, remaining);
        if (remaining > 0) continue;
      } else if (info.nlink > 1n) {
        if (links) links.set(key, (links.get(key) ?? 0) + 1);
        if (seen.has(key)) continue;
        seen.add(key);
      }
    }
    bytes += info.blocks * 512n;
    if (info.isDirectory()) {
      for (const entry of fs.readdirSync(file)) pending.push(path.join(file, entry));
    }
  }
  return bytes;
}

/** @typedef {{workspace: string, parent: string, home?: string, test_scope?: boolean, repo: string[], days: number,
 * cap: string, threshold: number, paths: Record<string, string>, plan: Plan, media_root?: string | null,
 * allowed_root: string, require_no_git?: boolean, cutoff?: number,
 * closed_candidate?: {cutoff: number, device: string, inode: string, deadline_ms: number}}} Request */
/** @typedef {{root: string, entry: string, device: string, inode: string, expires: string,
 * outputs: Array<{path: string, bytes: number}>, omitted: number, inventoryError?: boolean}} Plan */
const entryPattern = /^.+-([0-9]{13})-[0-9a-f-]{36}$/;
const day = 86400000;

/** @param {Request} request @param {boolean} create */
function trashRoots(request, create) {
  const home = request.home || path.join(os.homedir(), ".aiur", request.test_scope ? "test-state" : "");
  if (create) fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const build = (/** @type {string} */ base, /** @type {string[]} */ parts) => {
    if (!stat(base)) return null;
    let directory = fs.realpathSync(base);
    for (const part of parts) {
      directory = path.join(directory, part);
      if (!privateDirectory(directory, create)) return null;
    }
    return directory;
  };
  const primary = build(home, ["trash", ...request.repo]);
  const fallback = create && primary && requireDirectory(primary).dev === requireDirectory(request.workspace).dev
    ? null : build(request.parent, [request.test_scope ? ".aiur-test-trash" : ".aiur-trash"]);
  return [...new Set([primary, fallback].filter((root) => root !== null))];
}

/** @param {string} workspace @param {boolean} ignored */
function gitOutputPaths(workspace, ignored) {
  const args = ["-C", workspace, "ls-files", "-z", "--others", "--directory", "--exclude-standard"];
  if (ignored) args.push("--ignored");
  const output = execFileSync("git", args, { timeout: 5000, killSignal: "SIGKILL", maxBuffer: 16 * 1024 * 1024 });
  const decoded = output.toString();
  if (!Buffer.from(decoded).equals(output)) throw new Error("Workspace paths must be valid UTF-8 for output reporting");
  return decoded.split("\0").filter(Boolean).map((name) => name.replace(/\/$/, ""));
}

/** @param {string} workspace @param {number} threshold */
function inventory(workspace, threshold) {
  if (!stat(path.join(workspace, ".git"))) return { outputs: [], directories: [], omitted: 0 };
  const names = new Set([...gitOutputPaths(workspace, false), ...gitOutputPaths(workspace, true)]);
  // A path already covered by an untracked ancestor is reported and pruned with it.
  const candidates = [...names].filter((name) => {
    const parts = relativeParts(name);
    return !parts.slice(0, -1).some((_, index) => names.has(parts.slice(0, index + 1).join("/")));
  });
  const device = requireDirectory(workspace).dev;
  const seen = new Set();
  const sizes = candidates.map((relative) => {
    const file = leaf(workspace, relative);
    return { path: relative, bytes: Number(allocated(file, seen, device)), directory: stat(file)?.isDirectory() };
  });
  sizes.sort((a, b) => b.bytes - a.bytes);
  const total = sizes.reduce((sum, { bytes }) => sum + bytes, 0);
  const large = sizes.filter(({ bytes }) => bytes >= threshold);
  const reported = large.length || total < threshold ? large : sizes.filter(({ bytes }) => bytes > 0);
  return {
    outputs: reported.slice(0, 30).map(({ path, bytes }) => ({ path, bytes })),
    directories: sizes.filter(({ directory }) => directory).map(({ path }) => path),
    omitted: Math.max(0, reported.length - 30),
  };
}

/** @param {Request} request */
function closedCandidate(request) {
  const { parent, workspace, cutoff } = request;
  const info = stat(workspace);
  if (!info?.isDirectory() || cutoff === undefined || !stillEligible(request, info)) return null;
  const root = fs.realpathSync(parent);
  if (fs.realpathSync(workspace) !== path.join(root, path.basename(workspace))) return null;
  if (requireDirectory(root).dev !== info.dev) return null;
  const device = String(info.dev);
  const inode = String(info.ino);
  const bytes = allocated(workspace, new Set(), info.dev, cutoff);
  return bytes < 0n ? null : { bytes: Number(bytes), device, inode };
}

/** @param {Request} request @param {import("node:fs").BigIntStats} info */
function stillEligible(request, info) {
  const candidate = request.closed_candidate;
  if (!candidate) return true;
  return String(info.dev) === candidate.device && String(info.ino) === candidate.inode &&
    Number(info.mtimeMs) <= candidate.cutoff && Date.now() < candidate.deadline_ms;
}

/** @param {Request} request */
function inspectWorkspace(request) {
  const source = stat(request.workspace);
  if (!source) return null;
  if (!source.isDirectory()) throw new Error("Workspace must be a real directory");
  if (!stillEligible(request, source)) return null;
  const now = Date.now();
  const roots = trashRoots(request, true);
  const root = roots.find((directory) => requireDirectory(directory).dev === source.dev);
  if (!root) throw new Error("Workspace trash needs a same-filesystem destination");
  let details;
  try {
    details = inventory(request.workspace, request.threshold);
  } catch (error) {
    console.error(`Workspace output inventory failed: ${String(error)}`);
    details = { outputs: [], directories: [], omitted: 0, inventoryError: true };
  }
  const entry = `${path.basename(request.workspace)}-${now}-${randomUUID()}`;
  const directory = path.join(root, entry);
  fs.mkdirSync(directory, { mode: 0o700 });
  const { directories, ...notice } = details;
  fs.writeFileSync(path.join(directory, "outputs.json"), JSON.stringify(directories), { flag: "wx", mode: 0o600 });
  return { root, entry,
    device: String(source.dev), inode: String(source.ino),
    expires: new Date(now + request.days * day).toISOString(), ...notice };
}

/** @param {Request} request */
function moveWorkspace(request) {
  const { workspace, plan } = request;
  const info = stat(workspace);
  if (!info) return null;
  if (!info.isDirectory() || String(info.dev) !== plan.device || String(info.ino) !== plan.inode) {
    throw new Error("Workspace changed after inspection");
  }
  if (!entryPattern.test(plan.entry) || !trashRoots(request, false).includes(plan.root)) {
    throw new Error("Invalid trash destination");
  }
  const entry = path.join(plan.root, plan.entry);
  if (!privateDirectory(entry, false) || stat(path.join(entry, "workspace"))) {
    throw new Error("Trash destination was replaced");
  }
  if (!stillEligible(request, info)) return null;
  fs.renameSync(workspace, path.join(entry, "workspace"));
  return entry;
}

/** Move a checked auxiliary directory into the shared workspace trash. @param {Request} request */
function retainAuxiliary(request) {
  const source = request.workspace;
  const info = stat(source);
  if (!info) return null;
  if (!info.isDirectory()) throw new Error("Retention candidate must be a real directory");
  const sourceRoot = fs.realpathSync(request.allowed_root);
  const canonical = fs.realpathSync(source);
  if (canonical === sourceRoot || !inside(sourceRoot, canonical)) throw new Error("Retention candidate is outside its allowed root");
  const roots = trashRoots(request, true);
  const root = roots.find((directory) => requireDirectory(directory).dev === info.dev);
  if (!root) throw new Error("Retention trash needs a same-filesystem destination");
  const entry = `${path.basename(canonical)}-${Date.now()}-${randomUUID()}`;
  const directory = path.join(root, entry);
  fs.mkdirSync(directory, { mode: 0o700 });
  fs.writeFileSync(path.join(directory, "outputs.json"), "[]", { flag: "wx", mode: 0o600 });
  if (request.require_no_git) {
    const current = stat(source);
    if (!current || current.dev !== info.dev || current.ino !== info.ino || stat(path.join(source, ".git"))) {
      throw new Error("Workspace changed before quarantine");
    }
  }
  fs.renameSync(canonical, path.join(directory, "workspace"));
  return directory;
}

/** @param {string} root @param {number} now @param {number} days */
function sweepEntries(root, now, days) {
  return fs.readdirSync(root).sort().flatMap((name) => {
    const stamp = entryPattern.exec(name)?.[1];
    const entry = path.join(root, name);
    if (!stamp || !stat(entry)?.isDirectory()) return [];
    // The move may still be in progress on another instance.
    if (!stat(path.join(entry, "workspace")) && now - Number(stamp) < day) return [];
    return [{ entry, stamp: Number(stamp), expired: now - Number(stamp) >= day * days }];
  });
}

const ioWorkers = 4;

/** @param {string} target @param {string} reason */
async function purge(target, reason) {
  console.error(`Purging workspace trash (${reason}): ${JSON.stringify(target)}`);
  await fs.promises.rm(target, { recursive: true, force: true });
}

/** @param {string} entry */
function outputDirectories(entry) {
  const workspace = path.join(entry, "workspace");
  const info = stat(workspace);
  if (!info?.isDirectory()) return [];
  const manifest = path.join(entry, "outputs.json");
  if (!stat(manifest)?.isFile()) return [];
  const paths = JSON.parse(fs.readFileSync(manifest, "utf8"));
  return paths.flatMap((/** @type {string} */ relative) => {
    try {
      const target = leaf(workspace, relative);
      if (stat(target)?.isDirectory()) return [{ target, bytes: allocated(target, new Set(), info.dev) }];
    } catch (error) {
      console.error(`Skipping unmeasurable workspace output: ${String(error)}`);
    }
    return [];
  });
}

/** @param {string[]} paths @param {bigint} usage @param {bigint} cap
 * @param {Map<string, number>} links @param {string} reason */
async function prune(paths, usage, cap, links, reason) {
  let batch = [];
  for (const target of paths) {
    if (usage <= cap) break;
    if (batch.some((other) => inside(other, target) || inside(target, other))) {
      await Promise.all(batch.map((other) => purge(other, reason)));
      batch = [];
    }
    usage -= allocated(target, new Set(), undefined, Infinity, links, true);
    batch.push(target);
    if (batch.length >= ioWorkers) {
      await Promise.all(batch.map((target) => purge(target, reason)));
      batch = [];
    }
  }
  await Promise.all(batch.map((target) => purge(target, reason)));
  return usage;
}

/** @param {Request} request */
function sweepMedia(root, now, days, cap, request) {
  if (!root || !privateDirectory(root, false)) return;
  const canonical = fs.realpathSync(root);
  const uploads = new Map();
  for (const name of fs.readdirSync(canonical)) {
    if (!name.endsWith(".json")) continue;
    try {
      const metadata = JSON.parse(fs.readFileSync(path.join(canonical, name), "utf8"));
      if (!/^upl_[A-Za-z0-9_-]{24}$/.test(metadata.upload_id) || !/^med_[a-f0-9]{24}$/.test(metadata.attachment_id)) continue;
      const file = fs.realpathSync(metadata.path);
      if (!inside(canonical, file) || !stat(file)?.isFile()) continue;
      uploads.set(metadata.upload_id, { ...metadata, path: file });
    } catch { /* Ignore corrupt entries; never delete paths from invalid metadata. */ }
  }
  const ordered = [...uploads.values()].sort((a, b) => a.created_at - b.created_at);
  for (const item of ordered) {
    if (now - item.created_at >= days * day) moveMediaToTrash(item, canonical, request);
  }
  const active = ordered.filter((item) => now - item.created_at < days * day);
  let bytes = active.reduce((total, item) => total + BigInt(item.byte_size), 0n);
  for (const item of active) {
    if (bytes <= BigInt(cap)) break;
    moveMediaToTrash(item, canonical, request);
    bytes -= BigInt(item.byte_size);
  }
}

/** @param {Record<string, unknown>} item @param {string} root @param {Request} request */
function moveMediaToTrash(item, root, request) {
  const uploadId = /** @type {string} */ (item.upload_id);
  const attachmentId = /** @type {string} */ (item.attachment_id);
  const file = /** @type {string} */ (item.path);
  if (!inside(root, file)) return;
  const roots = trashRoots({ ...request, workspace: root }, true);
  const device = stat(root)?.dev;
  const destination = roots.find((candidate) => stat(candidate)?.dev === device);
  if (!destination) throw new Error("Thread media trash needs a same-filesystem destination");
  const entry = path.join(destination, `executor-thread-media-${Date.now()}-${randomUUID()}`);
  const saved = path.join(entry, "workspace");
  fs.mkdirSync(saved, { recursive: true, mode: 0o700 });
  for (const source of [file, path.join(root, uploadId + ".json"), path.join(root, attachmentId + ".json")]) {
    if (stat(source)) fs.renameSync(source, path.join(saved, path.basename(source)));
  }
}

async function sweep(request) {
  const now = Date.now();
  sweepMedia(request.media_root, now, request.days, request.cap, request);
  const entries = trashRoots(request, false).flatMap((root) => sweepEntries(root, now, request.days));
  const expired = entries.filter(({ expired }) => expired);
  for (let start = 0; start < expired.length; start += ioWorkers) {
    const batch = expired.slice(start, start + ioWorkers);
    for (const { entry } of batch) allocated(entry, new Set());
    await Promise.all(batch.map(({ entry }) => purge(entry, "retention age")));
  }

  const kept = entries.filter(({ expired }) => !expired);
  const cap = BigInt(request.cap);
  const inodes = new Set();
  const links = new Map();
  let usage = kept.reduce((bytes, { entry }) => bytes + allocated(entry, inodes, undefined, Infinity, links), 0n);
  if (usage <= cap) return null;

  const directories = kept.flatMap(({ entry }) => outputDirectories(entry));
  directories.sort((a, b) => a.bytes === b.bytes ? 0 : a.bytes > b.bytes ? -1 : 1);
  usage = await prune(directories.map(({ target }) => target), usage, cap, links, "size cap, untracked output");
  await prune(kept.sort((a, b) => a.stamp - b.stamp).map(({ entry }) => entry), usage, cap, links, "size cap");
  return null;
}

/** @param {Request} request */
function report(request) {
  const entries = trashRoots(request, false).flatMap((root) => {
    const now = Date.now();
    return fs.readdirSync(root).flatMap((name) => {
      const stamp = entryPattern.exec(name)?.[1];
      const entry = path.join(root, name);
      if (!stamp || now - Number(stamp) < day * request.days || !stat(path.join(entry, "workspace")) || !stat(entry)?.isDirectory()) return [];
      return [{ entry, stamp: Number(stamp) }];
    });
  });
  const candidates = entries.map(({ entry }) => ({ path: entry, bytes: Number(allocated(entry, new Set())), rule: "workspace_trash" }));
  const reclaimableBytes = candidates.reduce((total, candidate) => total + candidate.bytes, 0);
  return { reclaimable_bytes: reclaimableBytes, rules: { workspace_trash: reclaimableBytes }, candidates };
}

/** @type {Record<string, (request: Request) => unknown>} */
const actions = { closed_candidate: closedCandidate, prepare: inspectWorkspace, move: moveWorkspace, sweep, report, retain_auxiliary: retainAuxiliary,
  links: (/** @type {Request} */ request) => { installLinks(request); return null; } };
const [action, payload, workspace, parent] = process.argv.slice(1);
const request = JSON.parse(payload);
Promise.resolve().then(() => actions[action]({ ...request, workspace, parent }))
  .then((result) => console.log(JSON.stringify(result)))
  .catch((error) => {
    console.error(String(error));
    process.exitCode = 1;
  });
