// @ts-check
"use strict";

// HMAC signing for ticket-detail grants and media URLs. Elixir only passes the
// instance secret and the clock; every token rule lives here.
const { createHmac, timingSafeEqual } = require("node:crypto");

const GRANT_PREFIX = "tdg1";
const MAX_TICKETS = 500;
const MAX_GRANT_TTL = 86_400;
const MAX_MEDIA_TTL = 3_600;
const TICKET = /^[1-9][0-9]{0,9}$/;
const REPO = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;

/** @param {string} key @param {string} data */
const mac = (key, data) => createHmac("sha256", key).update(data).digest("base64url");

/** @param {string} a @param {string} b */
function same(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** @param {unknown} secret */
function key(secret) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("signing secret unavailable");
  return secret + ":aiur-ticket-detail";
}

/** @param {unknown} scope @returns {{repo: string} | {tickets: string[]} | null} */
function normalizeScope(scope) {
  if (!scope || typeof scope !== "object" || Object.keys(scope).length !== 1) return null;
  const value = /** @type {Record<string, unknown>} */ (scope);
  if (typeof value.repo === "string") {
    return REPO.test(value.repo) && value.repo.length <= 200 ? { repo: value.repo.toLowerCase() } : null;
  }
  if (!Array.isArray(value.tickets) || value.tickets.length < 1 || value.tickets.length > MAX_TICKETS) return null;
  const tickets = value.tickets.map((ticket) => String(ticket));
  if (!tickets.every((ticket) => TICKET.test(ticket))) return null;
  return { tickets: [...new Set(tickets)] };
}

/** @param {unknown} subject */
const validSubject = (subject) =>
  typeof subject === "string" && subject.trim() === subject && subject.length >= 1 && subject.length <= 200 && !/[\r\n]/.test(subject);

/** @param {{subject: unknown, scope: unknown, ttl_s?: unknown, secret: unknown, now: number}} input */
function mintGrant({ subject, scope, ttl_s = 900, secret, now }) {
  const normalized = normalizeScope(scope);
  const ttl = Number(ttl_s);
  if (!validSubject(subject) || !normalized || !Number.isInteger(ttl) || ttl < 1 || ttl > MAX_GRANT_TTL) return { error: "invalid_grant" };
  const exp = now + ttl;
  const body = Buffer.from(JSON.stringify({ sub: subject, scope: normalized, exp })).toString("base64url");
  return { token: [GRANT_PREFIX, body, mac(key(secret), body)].join("."), expires_at: exp };
}

/** @param {{token: unknown, secret: unknown, now: number}} input */
function verifyGrant({ token, secret, now }) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3 || parts[0] !== GRANT_PREFIX || !same(mac(key(secret), parts[1]), parts[2])) return { error: "invalid_grant" };
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return { error: "invalid_grant" };
  }
  const scope = normalizeScope(payload?.scope);
  if (!scope || !Number.isInteger(payload.exp)) return { error: "invalid_grant" };
  if (payload.exp <= now) return { error: "expired" };
  return { subject: payload.sub, scope, expires_at: payload.exp };
}

/** @param {{repo: string} | {tickets: string[]}} scope @param {string} identifier @param {string} repository */
function grantAllows(scope, identifier, repository) {
  if ("tickets" in scope) return scope.tickets.includes(identifier);
  return scope.repo === repository.toLowerCase();
}

/** @param {object} claim */
const encodeClaim = (claim) => Buffer.from(JSON.stringify(claim)).toString("base64url");

/** @param {string} secret @param {string} identifier @param {string} mediaId @param {number} exp */
const mediaSignature = (secret, identifier, mediaId, exp) => mac(key(secret) + ":ticket-media", `${identifier}\n${mediaId}\n${exp}`);

/** @param {string} secret @param {string} identifier @param {object} claim @param {number} exp */
function signMedia(secret, identifier, claim, exp) {
  const id = encodeClaim(claim);
  const sig = mediaSignature(secret, identifier, id, exp);
  return { id, url: `/api/v1/tickets/${identifier}/media/${id}?exp=${exp}&sig=${sig}` };
}

/** @param {{identifier: unknown, media_id: unknown, exp: unknown, sig: unknown, secret: unknown, now: number}} input */
function verifyMedia({ identifier, media_id, exp, sig, secret, now }) {
  const expires = Number(exp);
  if (typeof identifier !== "string" || typeof media_id !== "string" || typeof sig !== "string") return { error: "forbidden" };
  if (!Number.isInteger(expires) || expires <= now || expires > now + MAX_MEDIA_TTL) return { error: "forbidden" };
  if (!same(mediaSignature(String(secret), identifier, media_id, expires), sig)) return { error: "forbidden" };
  try {
    return { claim: JSON.parse(Buffer.from(media_id, "base64url").toString("utf8")) };
  } catch {
    return { error: "forbidden" };
  }
}

module.exports = { mintGrant, verifyGrant, grantAllows, signMedia, verifyMedia, MAX_MEDIA_TTL };
