// @ts-check
"use strict";

// Ticket detail entry point for the daemon: one JSON request on stdin, one
// JSON answer on stdout. Actions: project, mint_grant, verify_grant, verify_media.
const { project } = require("./projection.cts");
const { mintGrant, verifyGrant, grantAllows, verifyMedia } = require("./signing.cts");

/** @param {any} request */
function handle(request) {
  switch (request.action) {
    case "project":
      return project(request);
    case "mint_grant":
      return mintGrant(request);
    case "verify_grant": {
      const grant = verifyGrant(request);
      if ("error" in grant || !request.identifier) return grant;
      return grantAllows(grant.scope, request.identifier, request.repository ?? "") ? grant : { error: "out_of_scope" };
    }
    case "verify_media":
      return verifyMedia(request);
    default:
      return { error: "unknown_action" };
  }
}

// The daemon's port cannot half-close stdin, so the request is the first line.
const lines = require("node:readline").createInterface({ input: process.stdin });
lines.once("line", (line) => {
  let answer;
  try {
    answer = handle(JSON.parse(line));
  } catch {
    answer = { error: "invalid_request" };
  }
  process.stdout.write(JSON.stringify(answer), () => process.exit(0));
});
