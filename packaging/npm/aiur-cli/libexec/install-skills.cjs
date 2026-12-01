"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function linkSkill(target, link) {
  try {
    fs.symlinkSync(target, link, "dir");
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (
      fs.lstatSync(link).isSymbolicLink() &&
      path.resolve(path.dirname(link), fs.readlinkSync(link)) === target
    ) return;
    console.error(`aiur: existing skill at ${link} was preserved`);
    process.exitCode = 1;
  }
}

function installSkills(source) {
  const names = fs.readdirSync(source).filter((name) =>
    name.startsWith("aiur-") && fs.existsSync(path.join(source, name, "SKILL.md")),
  );
  if (!names.length) throw new Error(`No Aiur skills found in ${source}`);

  const directories = [".claude", ".codex", ".agents"].map((directory) =>
    path.join(os.homedir(), directory, "skills"),
  );

  for (const directory of directories) {
    fs.mkdirSync(directory, { recursive: true });
    for (const name of names) {
      linkSkill(path.join(source, name), path.join(directory, name));
    }
  }

  if (!process.exitCode) console.log("Aiur skills are available for Claude and Codex.");
}

const args = process.argv.slice(2);
if (args.length !== 1 || args[0] !== "install") {
  console.error("Usage: aiur skills install");
  process.exit(64);
}

try {
  const bundled = path.resolve(__dirname, "../share/skills");
  const checkout = path.resolve(__dirname, "../../../../.claude/skills");
  // The prepack script is only present in a source checkout.
  const fromCheckout = fs.existsSync(path.resolve(__dirname, "../scripts/bundle-skills.cjs"));
  installSkills(fromCheckout ? checkout : bundled);
} catch (error) {
  console.error(`aiur: unable to install skills: ${error.message}`);
  process.exitCode = 1;
}
