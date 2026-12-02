// @ts-check
"use strict";

// Media gallery for one ticket: workpad evidence paths, Command attachments,
// and media files at each merge commit. Only workspace-contained or
// repository-relative paths are ever listed; Elixir re-checks containment
// with PathSafety when it serves a file.
const fs = require("node:fs");
const path = require("node:path");
const { signMedia } = require("./signing.cts");

const TTL_S = 1_800;
const MAX_ITEMS = 100;
const MIME = /** @type {Record<string, string>} */ ({
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4",
});
const MEDIA_PATH = /(?:^|[\s(`"'[])((?:\/|\.\/)?[\w@.-]+(?:\/[\w@.-]+)*\.(?:png|jpe?g|gif|webp|mp4|webm|mov|mp3|wav|ogg|m4a))(?=$|[\s)`"'\],.;:])/gi;

/** @param {string} file */
const mimeFor = (file) => MIME[path.extname(file).toLowerCase()];
/** @param {string} mime */
const kindFor = (mime) => mime.split("/")[0];

/** A repository-relative path with no traversal, or null.
 * @param {string} candidate */
function relativePath(candidate) {
  const clean = candidate.replace(/^\.\//, "");
  if (path.isAbsolute(clean) || clean.includes("\\") || clean.includes("\0")) return null;
  return clean.split("/").every((part) => part && part !== "." && part !== "..") ? clean : null;
}

/** Paths named on the workpad's evidence lines (lines that say evidence, or embed an image).
 * @param {string | null} workpad */
function evidencePaths(workpad) {
  if (!workpad) return [];
  const lines = workpad.split("\n").filter((line) => /evidence|screenshot|recording|clip|!\[/i.test(line));
  return lines.flatMap((line) => [...line.matchAll(MEDIA_PATH)].map((match) => ({ path: match[1], caption: captionFor(line) })));
}

/** @param {string} line */
function captionFor(line) {
  return line.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*_>#-]|\[[ x]\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 140) || null;
}

/** Resolve a named path inside the workspace without following it out.
 * @param {string | null} workspace @param {string} named */
function workspaceFile(workspace, named) {
  if (!workspace) return null;
  try {
    const root = fs.realpathSync(workspace);
    const real = fs.realpathSync(path.resolve(root, named));
    const stat = fs.statSync(real);
    if (!real.startsWith(root + path.sep) || !stat.isFile()) return null;
    return { relative: path.relative(root, real).split(path.sep).join("/"), bytes: stat.size };
  } catch {
    return null;
  }
}

/** @param {any} facts @param {string} secret @param {number} now */
function gallery(facts, secret, now) {
  const exp = now + TTL_S;
  const expires_at = new Date(exp * 1000).toISOString();
  const item = (/** @type {object} */ claim, /** @type {Record<string, unknown>} */ fields) => {
    const signed = signMedia(secret, facts.identifier, claim, exp);
    return { id: signed.id, ...fields, url: signed.url, thumb_url: fields.kind === "image" ? signed.url : null, expires_at };
  };
  const merges = Array.isArray(facts.merges) ? facts.merges : [];
  const lastMerge = merges[merges.length - 1];
  const seen = new Set();
  const items = [];

  for (const { path: named, caption } of evidencePaths(facts.workpad)) {
    const mime = mimeFor(named);
    const local = workspaceFile(facts.workspace, named);
    const relative = local?.relative ?? relativePath(named);
    if (!mime || !relative || seen.has(relative)) continue;
    if (local) {
      seen.add(relative);
      items.push(item({ k: "w", p: relative }, { kind: kindFor(mime), mime, bytes: local.bytes, source: "workpad", round: merges.length || null, caption, path: relative }));
    } else if (lastMerge?.merge_commit_sha) {
      seen.add(relative);
      items.push(item({ k: "g", s: lastMerge.merge_commit_sha, p: relative }, { kind: kindFor(mime), mime, bytes: null, source: "workpad", round: merges.length, caption, path: relative }));
    }
  }

  merges.forEach((/** @type {any} */ merge, /** @type {number} */ index) => {
    for (const changed of merge.changed_paths ?? []) {
      const mime = mimeFor(changed);
      const relative = relativePath(changed);
      if (!mime || !relative || seen.has(relative) || !merge.merge_commit_sha) continue;
      seen.add(relative);
      items.push(item({ k: "g", s: merge.merge_commit_sha, p: relative }, { kind: kindFor(mime), mime, bytes: null, source: "merge_commit", round: index + 1, caption: path.basename(relative), path: relative }));
    }
  });

  for (const command of facts.commands ?? []) {
    for (const media of command.media ?? []) {
      if (typeof media?.attachment_id !== "string" || typeof command.decision_id !== "string") continue;
      const kind = media.kind === "animated_image" ? "image" : media.kind;
      items.push(item({ k: "c", d: command.decision_id, a: media.attachment_id }, { kind, mime: media.mime_type ?? null, bytes: media.byte_size ?? null, source: "command", round: null, caption: media.caption ?? media.alt_text ?? null, path: null }));
    }
  }

  return items.slice(0, MAX_ITEMS);
}

module.exports = { gallery, evidencePaths, relativePath, mimeFor };
