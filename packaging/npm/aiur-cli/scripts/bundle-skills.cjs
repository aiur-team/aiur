"use strict";

const fs = require("node:fs");
const path = require("node:path");

const source = path.resolve(__dirname, "../../../../.claude/skills");
const bundle = path.resolve(__dirname, "../share/skills");
const names = fs.readdirSync(source).filter((name) =>
  name.startsWith("aiur-") && fs.existsSync(path.join(source, name, "SKILL.md")),
);

const required = ["aiur-about", "aiur-agent", "aiur-init", "aiur-run"];
const missing = required.filter((name) => !names.includes(name));
if (missing.length) {
  throw new Error(`Missing Aiur skill sources: ${missing.join(", ")}`);
}

fs.rmSync(bundle, { recursive: true, force: true });
for (const name of names) {
  fs.cpSync(path.join(source, name), path.join(bundle, name), { recursive: true });
}
