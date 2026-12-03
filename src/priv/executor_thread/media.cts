// @ts-check
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const uploadPattern = /^upl_[A-Za-z0-9_-]{24}$/;
const attachmentPattern = /^med_[a-f0-9]{24}$/;
const day = 86_400_000;

/** @param {string} directory */
function ensureRoot(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const info = fs.lstatSync(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== (process.getuid?.() ?? -1) || (info.mode & 0o022) !== 0) throw new Error("unsafe media root");
  return fs.realpathSync(directory);
}

/** @param {string} root @param {string} file */
function contained(root, file) {
  const resolved = fs.realpathSync(file);
  if (resolved === root || !resolved.startsWith(root + path.sep)) throw new Error("media path escaped root");
  return resolved;
}

/** @param {string} source @param {string} mime @param {string} name @param {Request} request */
function store(source, mime, name, request) {
  const info = fs.statSync(source);
  if (!info.isFile()) throw new Error("invalid_upload");
  const rule = Object.values(request.rules).find((/** @type {Rule} */ value) => value.mime_types.includes(mime));
  if (!rule) throw new Error("unsupported_attachment_type");
  if (info.size > rule.max_bytes) throw new Error("upload_too_large");
  const root = ensureRoot(request.root);
  const uploadId = "upl_" + crypto.randomBytes(18).toString("base64url");
  const target = path.join(root, uploadId + ".bin");
  const attachmentId = "med_" + crypto.createHash("sha256").update(target).digest("hex").slice(0, 24);
  fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
  try {
    fs.chmodSync(target, 0o600);
    const copied = fs.statSync(target);
    if (copied.size !== info.size || copied.size > rule.max_bytes) throw new Error("upload_too_large");
    const kind = Object.entries(request.rules).find(([, value]) => value.mime_types.includes(mime))?.[0];
    if (!kind) throw new Error("unsupported_attachment_type");
    const metadata = { upload_id: uploadId, attachment_id: attachmentId, name: safeName(name), kind, mime_type: mime, byte_size: copied.size, path: target, created_at: Date.now() };
    writeMetadata(root, uploadId, metadata);
    writeMetadata(root, attachmentId, metadata);
    return publicUpload(metadata);
  } catch (error) {
    fs.rmSync(target, { force: true });
    fs.rmSync(path.join(root, uploadId + ".json"), { force: true });
    fs.rmSync(path.join(root, attachmentId + ".json"), { force: true });
    throw error;
  }
}

/** @param {string} name */
function safeName(name) {
  const base = path.basename(String(name || "attachment")).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 160);
  return base || "attachment";
}

/** @param {string} root @param {string} key @param {object} metadata */
function writeMetadata(root, key, metadata) {
  fs.writeFileSync(path.join(root, key + ".json"), JSON.stringify(metadata), { flag: "wx", mode: 0o600 });
}

/** @param {string} root @param {string} key @param {RegExp} pattern */
function readMetadata(root, key, pattern) {
  if (!pattern.test(key)) throw new Error("attachment_unknown");
  const metadataPath = path.join(root, key + ".json");
  let metadata;
  try {
    if (!fs.lstatSync(metadataPath).isFile()) throw new Error("attachment_unknown");
    metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT") throw new Error("attachment_unknown");
    throw error;
  }
  const file = contained(root, metadata.path);
  const info = fs.statSync(file);
  if (!info.isFile() || info.size !== metadata.byte_size || !uploadPattern.test(metadata.upload_id) || !attachmentPattern.test(metadata.attachment_id)) throw new Error("attachment_unknown");
  return { ...metadata, path: file };
}

/** @param {object} metadata */
function publicUpload(metadata) {
  return { upload_id: metadata.upload_id, kind: metadata.kind, mime_type: metadata.mime_type, byte_size: metadata.byte_size, name: metadata.name };
}

/** @param {Request} request */
function upload(request) {
  return store(request.source, request.mime_type, request.filename, request);
}

/** @param {Request} request */
function importPath(request) {
  const extension = path.extname(request.source).toLowerCase();
  const mime = ({ ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif",
    ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg", ".wav": "audio/wav",
    ".webm": "video/webm", ".mp4": "video/mp4", ".mov": "video/quicktime" })[extension];
  if (!mime) throw new Error("unsupported_attachment_type");
  return store(request.source, mime, path.basename(request.source), request);
}

/** @param {Request} request */
function resolve(request) {
  const id = request.attachment?.upload_id;
  return { ...readMetadata(ensureRoot(request.root), id, uploadPattern), alt_text: request.attachment.alt_text || null, caption: request.attachment.caption || null };
}

/** @param {Request} request */
function prepare(request) {
  if (!Array.isArray(request.attachments) || request.attachments.length > 8) throw new Error("too_many_attachments");
  const items = request.attachments.map((attachment) => {
    const metadata = readMetadata(ensureRoot(request.root), attachment.upload_id, uploadPattern);
    return { ...metadata, alt_text: attachment.alt_text || metadata.name, caption: attachment.caption || null };
  });
  const body = items.length ? "\n\nAttachments (open these local files):\n" + items.map(({ path: file }) => `- ${file}`).join("\n") + "\n" + items.map(({ attachment_id }) => `<!--aiur-thread-media:${attachment_id}-->\n`).join("") : "";
  return { body, items };
}

/** @param {Request} request */
function find(request) {
  return readMetadata(ensureRoot(request.root), request.attachment_id, attachmentPattern);
}

/** @param {Request} request */
function findMany(request) {
  if (!Array.isArray(request.attachment_ids) || request.attachment_ids.length > 800) throw new Error("attachment_unknown");
  const root = ensureRoot(request.root);
  return request.attachment_ids.map((attachmentId) => {
    try {
      return readMetadata(root, attachmentId, attachmentPattern);
    } catch (error) {
      if (error.message === "attachment_unknown") return null;
      throw error;
    }
  });
}

/** @type {Record<string, (request: Request) => unknown>} */
const actions = { upload, import: importPath, prepare, resolve, find, find_many: findMany };
if (require.main === module || actions[process.argv[1]]) {
  const [action, json] = process.argv.slice(1);
  try {
    const result = actions[action](JSON.parse(json));
    console.log(JSON.stringify({ ok: result }));
  } catch (error) {
    const reason = String(error.message || error);
    const known = new Set(["invalid_upload", "unsupported_attachment_type", "upload_too_large", "attachment_unknown", "too_many_attachments"]);
    console.log(JSON.stringify({ error: known.has(reason) ? reason : "upload_storage_unavailable" }));
  }
} else {
  module.exports = { find: actions.find, find_many: actions.find_many };
}

/** @typedef {{mime_types: string[], max_bytes: number}} Rule */
/** @typedef {{root: string, source: string, mime_type: string, filename: string, attachment?: Record<string, string>, attachment_id?: string, attachment_ids?: string[], attachments?: Array<Record<string, string>>, rules: Record<string, Rule>}} Request */
