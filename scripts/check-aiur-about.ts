import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function matches(text: string, pattern: RegExp): string[] {
  return Array.from(text.matchAll(pattern), (match) => match[1]);
}

function section(markdown: string, heading: string): string {
  return markdown.split(`\n### ${heading}\n`)[1]?.split(/\n#{1,3} /)[0] ?? "";
}

function inventoryErrors(kind: string, expected: string[], mentioned: string[]): string[] {
  const actual = new Set(mentioned);
  const source = new Set(expected);
  return [
    ...[...source].filter((value) => !actual.has(value)).map((value) => `Missing ${kind}: ${value}`),
    ...[...actual].filter((value) => !source.has(value)).map((value) => `Stale ${kind}: ${value}`),
  ].sort();
}

export function checkAiurAbout(root: string): string[] {
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  const about = read(".claude/skills/aiur-about/SKILL.md");
  const manifest = JSON.parse(read("components.json")) as { component_files: string[] };
  const components = manifest.component_files
    .map((file) => JSON.parse(read(file)) as { id: string; status: string })
    .filter(({ status }) => status !== "planned")
    .map(({ id }) => id);

  // The CLI reference index lists the public command groups in its topic list.
  const cliIndex = read("website/docs-app/reference/cli.md").split(/^## /m)[0];
  const cliGroups = matches(cliIndex, /^- \[[^\]]+\]\(\.\/([a-z-]+)\)$/gm);
  // The launcher help also names command families with public subcommands.
  const cliHelp = read("packaging/npm/aiur-cli/libexec/aiur-engine.sh")
    .split(/^usage\(\) \{$/m)[1].split(/^}$/m)[0];
  const subcommandGroups = matches(cliHelp, /^ +aiur ([a-z][a-z-]*) \[?[a-z][a-z-]*(?=[ |\]\n])/gm);
  const aboutCli = section(about, "CLI command groups");

  // Live routes are dashboard pages. Controller routes also serve redirects,
  // media, and assets. Compare full paths so detail pages are covered too.
  const routeDir = "src/lib/aiur_web/routes";
  const routeFiles = readdirSync(join(root, routeDir))
    .filter((name) => name.endsWith(".ex"))
    .map((name) => join(routeDir, name));
  const liveRoutes = ["src/lib/aiur_web/router.ex", ...routeFiles]
    .flatMap((file) => matches(read(file), /^\s*live(?:\(\s*| +)"([^"]+)"/gm));

  return [
    ...inventoryErrors("component", components, matches(section(about, "Components"), /`([a-z0-9-]+)`/g)),
    ...inventoryErrors("CLI reference topic", cliGroups, matches(aboutCli, /\]\(https:\/\/aiur\.team\/docs\/reference\/([a-z-]+)\)/g)),
    ...inventoryErrors("CLI command group", subcommandGroups, matches(aboutCli, /`([a-z-]+)`/g)),
    ...inventoryErrors("dashboard page", liveRoutes, matches(section(about, "Dashboard pages"), /`(\/[^ `]*)`/g)),
  ];
}

if (import.meta.main) {
  const errors = checkAiurAbout(fileURLToPath(new URL("..", import.meta.url)));
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else {
    console.log("aiur-about covers shipped components, CLI command groups and dashboard pages");
  }
}
