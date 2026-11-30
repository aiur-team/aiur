import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkAiurAbout } from "./check-aiur-about";

let root: string;
const cli = "website/docs-app/reference/cli.md";
const launcher = "packaging/npm/aiur-cli/libexec/aiur-engine.sh";
const routes = "src/lib/aiur_web/routes/example.ex";
const skill = ".claude/skills/aiur-about/SKILL.md";
const topic = "- [Launch](./cli-launch)\n";
const live = 'live("/build", BuildLive, :index)\n';

function write(filename: string, content: string) {
  const file = join(root, filename);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function listComponents(ids: string[]) {
  write("components.json", JSON.stringify({ component_files: ids.map((id) => `components/${id}.json`) }));
}

function setHelp(...commands: string[]) {
  write(launcher, ["usage() {", ...commands.map((command) => `       aiur ${command}`), "}", ""].join("\n"));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "aiur-about-"));
  listComponents(["build", "future"]);
  write("components/build.json", '{"id":"build","status":"core"}');
  write("components/future.json", '{"id":"future","status":"planned"}');
  write(cli, topic);
  setHelp("queue show", "queue add");
  write("src/lib/aiur_web/router.ex", "");
  write(routes, live);
  write(skill, [
    "# What Aiur is", "### Components", "`build`", "### CLI command groups",
    "- [Launch](https://aiur.team/docs/reference/cli-launch)", "`queue`",
    "### Dashboard pages", "`/build`",
  ].join("\n"));
});

afterEach(() => rmSync(root, { recursive: true }));

test("complete coverage ignores planned components and dashboard redirects", () => {
  write(routes, live + 'get("/legacy", RedirectController, :show)\n');
  expect(checkAiurAbout(root)).toEqual([]);
});

test("adding a shipped component requires an explainer mention", () => {
  write("components/future.json", '{"id":"future","status":"experimental"}');
  expect(checkAiurAbout(root)).toEqual(["Missing component: future"]);
});

test("adding a CLI reference topic requires an explainer link", () => {
  write(cli, topic + "- [Reports](./cli-reports)\n");
  expect(checkAiurAbout(root)).toEqual(["Missing CLI reference topic: cli-reports"]);
});

test("adding a CLI command group requires an explainer mention", () => {
  setHelp("queue show", "reports list");
  expect(checkAiurAbout(root)).toEqual(["Missing CLI command group: reports"]);
});

test("adding a dashboard page requires its route in the explainer", () => {
  write(routes, live + 'live("/reports/:id", ReportsLive, :show)\n');
  expect(checkAiurAbout(root)).toEqual(["Missing dashboard page: /reports/:id"]);
});

test("removed surfaces require removing their explainer entries", () => {
  listComponents(["future"]);
  write(cli, "# CLI\n");
  setHelp();
  write(routes, "");
  expect(checkAiurAbout(root)).toEqual([
    "Stale component: build",
    "Stale CLI reference topic: cli-launch",
    "Stale CLI command group: queue",
    "Stale dashboard page: /build",
  ]);
});
