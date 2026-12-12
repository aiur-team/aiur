import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { failedSpecAnnotationLines } from "../support/github-failure-annotations.mjs";
import GitHubFailureReporter from "../support/github-failure-reporter.mjs";
import {
  PROBE_SPECS,
  parseQuarantine,
  quarantineArgs,
  quarantineNotices,
  readQuarantine,
  runnableSpec,
} from "./browser-quarantine.mjs";
import { withQuarantine } from "./browser-quarantine.mjs";
import { playwrightChildEnvironment } from "./run-browser-tests.mjs";

const browserRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

// Real flake of 2026-10-18: #5118 (main + merge group 39133390224).
const list = [
  "# BrowserSpec, spec path (as the failure annotation names it), and tracking ticket. Tabs delimit fields.",
  "BrowserSpec\tsrc/browser/tests/build-home-list.browser.spec.mjs\tB4 server paging disables duplicate clicks\t42\t#5118",
  "",
].join("\n");

// Playwright's --grep subject: project, file relative to testDir, describe and title joined by spaces.
const subject = (file, title) => ` ${file} ${title}`;

test("blocking runs skip only the listed test inside its spec file", () => {
  const args = quarantineArgs(parseQuarantine(list), {});
  assert.equal(args[0], "--grep-invert");
  assert.ok(args.includes("--pass-with-no-tests"));
  const pattern = new RegExp(args[1]);
  assert.match(
    subject(
      "build-home-list.browser.spec.mjs",
      "B4 server paging disables duplicate clicks",
    ),
    pattern,
  );
  assert.doesNotMatch(
    subject(
      "build-home-list.browser.spec.mjs",
      "B4 server paging allows another test",
    ),
    pattern,
  );
  assert.doesNotMatch(
    subject("build-home-usage.browser.spec.mjs", "usage 1440 dark gruvbox n4"),
    pattern,
  );
  assert.doesNotMatch(
    subject("build-home-list-unit.browser.spec.mjs", "B4 server paging"),
    pattern,
  );
  assert.doesNotMatch(
    subject("nested/build-home-list.browser.spec.mjs", "B4 server paging"),
    pattern,
  );
});

test("a list entry uses the per-test identity emitted by the failure annotation", () => {
  const [line] = failedSpecAnnotationLines([
    {
      file: path.join(browserRoot, "tests/build-home-list.browser.spec.mjs"),
      status: "failed",
      title: "B4 server paging disables duplicate clicks",
      line: 42,
    },
  ]);
  assert.match(
    line,
    /new-failure :: BrowserSpec :: src\/browser\/tests\/build-home-list\.browser\.spec\.mjs :: B4 server paging disables duplicate clicks :: 42/,
  );
  assert.deepEqual(
    parseQuarantine(
      "BrowserSpec\tsrc/browser/tests/build-home-list.browser.spec.mjs\tB4 server paging disables duplicate clicks\t42\t#5118",
    ),
    [
      {
        spec: "src/browser/tests/build-home-list.browser.spec.mjs",
        ticket: "#5118",
        title: "B4 server paging disables duplicate clicks",
        line: 42,
      },
    ],
  );
  assert.deepEqual(
    parseQuarantine(
      "BrowserSpec\tsrc/browser/tests/build-home-list.browser.spec.mjs\t#5118",
    ),
    [
      {
        spec: "src/browser/tests/build-home-list.browser.spec.mjs",
        ticket: "#5118",
        title: null,
        line: null,
      },
    ],
  );
  assert.equal(
    runnableSpec({
      spec: "src/browser/tests/build-home-list.browser.spec.mjs",
    }),
    "tests/build-home-list.browser.spec.mjs",
  );
});

test("the quarantine step and an empty list add no filter", () => {
  assert.deepEqual(
    quarantineArgs(parseQuarantine(list), { AIUR_RUN_QUARANTINED: "1" }),
    [],
  );
  assert.deepEqual(quarantineArgs([], {}), []);
});

test("a blocking run prints each quarantined test and the override", () => {
  assert.deepEqual(quarantineNotices(parseQuarantine(list), {}), [
    "Skipped by quarantine (#5118): B4 server paging disables duplicate clicks (tests/build-home-list.browser.spec.mjs:42); set AIUR_RUN_QUARANTINED=1 to run it.",
  ]);
  assert.deepEqual(
    quarantineNotices(parseQuarantine(list), { AIUR_RUN_QUARANTINED: "1" }),
    [],
  );
  assert.match(
    readFileSync(
      path.join(browserRoot, "scripts/run-browser-tests.mjs"),
      "utf8",
    ),
    /quarantineNotices\(quarantine, environment\)/,
  );
});

test("a caller's --grep-invert survives the quarantine filter", () => {
  const entries = parseQuarantine(list);
  const args = withQuarantine(
    ["tests/x.spec.mjs", "--grep-invert", "full acceptance", "--workers=1"],
    entries,
    {},
  );
  assert.equal(args.filter((arg) => arg === "--grep-invert").length, 1);
  const pattern = new RegExp(args[args.indexOf("--grep-invert") + 1]);
  assert.match(
    subject("x.spec.mjs", "B1 Gantt full acceptance composition"),
    pattern,
  );
  assert.match(
    subject(
      "build-home-list.browser.spec.mjs",
      "B4 server paging disables duplicate clicks",
    ),
    pattern,
  );
  assert.doesNotMatch(
    subject("x.spec.mjs", "B1 Gantt composition parity"),
    pattern,
  );
  assert.deepEqual(withQuarantine(["a", "--grep-invert", "b"], [], {}), [
    "a",
    "--grep-invert",
    "b",
  ]);
  assert.deepEqual(withQuarantine(["a"], entries, {}), [
    "a",
    ...quarantineArgs(entries, {}),
  ]);
});

test("the checked-in list parses", () => {
  assert.ok(Array.isArray(readQuarantine()));
  assert.ok(readQuarantine().length > 0);
});

test("the quarantine directory reads one file per ticket and rejects a row under another ticket", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "browser-quarantine-"));
  try {
    writeFileSync(path.join(dir, "5118.txt"), list);
    writeFileSync(
      path.join(dir, "7.txt"),
      "BrowserSpec\tsrc/browser/tests/a.browser.spec.mjs\t#7\n",
    );
    writeFileSync(path.join(dir, "README.md"), "not a row\n");
    assert.deepEqual(
      readQuarantine(dir).map((entry) => [entry.spec, entry.ticket]),
      [
        ["src/browser/tests/build-home-list.browser.spec.mjs", "#5118"],
        ["src/browser/tests/a.browser.spec.mjs", "#7"],
      ],
    );
    assert.deepEqual(readQuarantine(path.join(dir, "missing")), []);
    writeFileSync(
      path.join(dir, "8.txt"),
      "BrowserSpec\tsrc/browser/tests/b.browser.spec.mjs\t#9\n",
    );
    assert.throws(() => readQuarantine(dir), /8\.txt: every row must name ticket #8/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a malformed entry fails loudly instead of quarantining nothing", () => {
  assert.throws(
    () => parseQuarantine("BrowserSpec\tsrc/browser/tests/a.browser.spec.mjs"),
    /line 1/,
  );
  assert.throws(
    () => parseQuarantine("Spec\tsrc/browser/tests/a.browser.spec.mjs\t#1"),
    /line 1/,
  );
  assert.throws(
    () => parseQuarantine("BrowserSpec\tsrc/browser/../a.spec.mjs\t#1"),
    /line 1/,
  );
});

test("the intentional-failure probe is never annotated, filtered or quarantinable", () => {
  const probes = PROBE_SPECS.map((spec) => ({
    file: path.join(browserRoot, spec.replace(/^src\/browser\//, "")),
    status: "failed",
  }));
  assert.deepEqual(failedSpecAnnotationLines(probes), []);
  for (const spec of PROBE_SPECS)
    assert.throws(() => parseQuarantine(`BrowserSpec\t${spec}\t#1`), /line 1/);

  const previous = {
    actions: process.env.GITHUB_ACTIONS,
    expect: process.env.AIUR_BROWSER_EXPECT_FAILURE,
  };
  const output = [];
  const reporter = new GitHubFailureReporter({}, (line) => output.push(line));
  reporter.onTestEnd(
    {
      location: {
        file: path.join(browserRoot, "tests/build-home-list.browser.spec.mjs"),
      },
    },
    { status: "failed" },
  );

  try {
    process.env.GITHUB_ACTIONS = "true";
    process.env.AIUR_BROWSER_EXPECT_FAILURE = "1";
    reporter.onEnd();
    assert.deepEqual(output, []);
  } finally {
    for (const [name, value] of [
      ["GITHUB_ACTIONS", previous.actions],
      ["AIUR_BROWSER_EXPECT_FAILURE", previous.expect],
    ]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }

  assert.deepEqual(
    quarantineArgs(parseQuarantine(list), { AIUR_BROWSER_EXPECT_FAILURE: "1" }),
    [],
  );
  assert.match(
    readFileSync(
      path.join(browserRoot, "scripts/verify-failure-artifacts.mjs"),
      "utf8",
    ),
    /AIUR_BROWSER_EXPECT_FAILURE: '1'/,
  );
});

test("the Playwright child sees GITHUB_ACTIONS, so the config turns on the failure reporter in CI", () => {
  const child = playwrightChildEnvironment(
    {
      GITHUB_ACTIONS: "true",
      AIUR_BROWSER_EXPECT_FAILURE: "1",
      PATH: "/usr/bin",
    },
    4321,
    "/tmp/artifacts",
  );
  assert.equal(child.GITHUB_ACTIONS, "true");
  assert.equal(child.AIUR_BROWSER_EXPECT_FAILURE, "1");
});
