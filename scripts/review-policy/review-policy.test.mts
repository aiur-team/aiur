import {strict as assert} from "node:assert";
import {test} from "node:test";
import {classifyChanges, landingAction, resolvePolicy, reviewRefusals} from "../../src/priv/workflow_engine/review_policy.mts";

const head = "a".repeat(40);
const older = "b".repeat(40);
const evidence: Parameters<typeof reviewRefusals>[0] = {
  mode: "required", head, author: 10, ticket: "42", standing: [], comments: [],
  humans: ["kevin", "worker"], excluded: ["worker"], worker: "worker", handoff: false,
  queuedBranch: false, nativeReview: false, pending: [],
};

test("a PR-bound off override cannot be borrowed, and an editable ticket link only strengthens the gate", () => {
  const policy = {
    mode: "required" as const, basis: "repository",
    tickets: {
      "42": {mode: "off" as const, basis: "technical", pull_request: 17},
      "8": {mode: "required" as const, basis: "creative"},
    },
  };
  assert.deepEqual(resolvePolicy(policy, "42", [], 17), {mode: "off", basis: "technical", source: "ticket #42"});
  assert.equal(resolvePolicy(policy, "42", [], 18).source, "repository");
  assert.equal(resolvePolicy(policy, null, ["42"], 17).mode, "required");
  assert.deepEqual(resolvePolicy(policy, "42", ["8"], 17), {mode: "required", basis: "creative", source: "ticket #8"});
  assert.equal(resolvePolicy({...policy, mode: "off"}, "8", [], 18).mode, "required");
});

test("required mode checks the current human review and native queue protection", () => {
  const approval = {state: "APPROVED", commit_id: head, user: {id: 11, type: "User", login: "Kevin"}};
  const stale = {...approval, commit_id: older};
  const worker = {...approval, user: {...approval.user, login: "worker"}};
  const self = {...approval, user: {...approval.user, id: 10}};
  const app = {...approval, user: {...approval.user, type: "Bot"}};
  for (const review of [stale, worker, self, app]) {
    assert.deepEqual(reviewRefusals({...evidence, standing: [review]}), ["human approval at current head required"]);
  }
  assert.deepEqual(reviewRefusals({...evidence, standing: [approval]}), []);
  assert.deepEqual(reviewRefusals({...evidence, standing: [approval], queuedBranch: true}), [
    "required review needs a GitHub approval rule with stale-review dismissal on queued branches",
  ]);
});

test("off mode requires worker attestation, a head receipt, and green required checks", () => {
  const review = {
    state: "COMMENTED", commit_id: head, user: {id: 10, type: "User", login: "worker"},
    body: `Aiur self-review at ${head}: reviewed the tests`,
  };
  const off = {...evidence, mode: "off" as const, comments: [review], handoff: true};
  assert.deepEqual(reviewRefusals(off), []);
  assert.deepEqual(reviewRefusals({...off, comments: [{...review, commit_id: older}]}), [
    "worker self-review at current head required",
  ]);
  assert.deepEqual(reviewRefusals({...off, handoff: false, pending: ["build"]}), [
    "worker handoff at current head required", "required check has not passed: build",
  ]);
});

test("landing leaves foreign tickets alone and withdraws armed, held, or blocked work", () => {
  const observation = {phase: "observe" as const, open: true, sameBase: true, draft: false, held: false, ticket: {state: "ci-wait"}};
  assert.equal(landingAction(observation), "read");
  assert.equal(landingAction({...observation, draft: true}), "withdraw");
  assert.equal(landingAction({...observation, ticket: {state: "foreign"}, held: true}), "leave");
  assert.equal(landingAction({...observation, ticket: {state: "ci-wait", paused: true}}), "withdraw");

  const ready = {phase: "deliver" as const, armed: false, queued: false, queuedBranch: false, customChecks: false, refusals: [], blockingCommands: []};
  assert.equal(landingAction(ready), "merge");
  assert.equal(landingAction({...ready, queuedBranch: true}), "enqueue");
  assert.equal(landingAction({...ready, armed: true}), "withdraw");
  assert.equal(landingAction({...ready, blockingCommands: ["creative-review"]}), "withdraw");
  assert.equal(landingAction({...ready, customChecks: true}), "leave");
});

function changed(filename: string) {
  return {filename, status: "modified", additions: 1, deletions: 0};
}

const sitePage = changed("website/docs-app/guide/intro.md");
const sitePatch = (line: string) => `@@ -1 +1,2 @@\n Intro\n+${line}`;

test("only complete sets of eligible paths get an enabled class, including both sides of renames", () => {
  const enabled = ["docs", "tests", "quarantine"] as const;
  const docs = [changed("README.md"), {...sitePage, patch: sitePatch("New paragraph.")}, changed("docs/example.md"), changed("src/docs/guide.md"), changed("CONTRIBUTING.md")];
  const tests = [changed("src/test/spec.exs"), changed("packages/web/widget.test.ts"), changed("packages/web/tests/fixtures/input.json")];
  assert.equal(classifyChanges(docs, [...enabled]), "docs");
  assert.equal(classifyChanges(tests, [...enabled]), "tests");
  assert.equal(classifyChanges(tests, ["docs"]), null);
  assert.equal(classifyChanges([...docs, ...tests], [...enabled]), null);
  assert.equal(classifyChanges([{...changed("docs/example.md"), status: "renamed", previous_filename: "src/lib/example.ex"}], [...enabled]), null);
  assert.equal(classifyChanges([changed("src/lib/example.test.ex")], [...enabled]), null);
  assert.equal(classifyChanges([], [...enabled]), null);
});

for (const [name, line] of [
  ["script", "<Script setup>"],
  ["style", "<style scoped>"],
  ["iframe", "< iframe src=\"/preview\">"],
  ["include", "<!--@include: ./other.md-->"],
  ["front-matter head", "  Head :"],
  ["interpolation", "Total: {{ count }}"],
]) {
  test(`VitePress ${name} requires review`, () => {
    assert.equal(classifyChanges([{...sitePage, patch: sitePatch(line)}], ["docs"]), null);
  });
}

test("VitePress missing patch requires review even for a test-shaped filename", () => {
  assert.equal(classifyChanges([{...sitePage, filename: "website/docs-app/intro.test.md"}], ["docs", "tests"]), null);
});

test("VitePress incomplete patch requires review", () => {
  assert.equal(classifyChanges([{...sitePage, additions: 2, patch: sitePatch("New paragraph.")}], ["docs"]), null);
});

for (const path of [
  ".claude/skills/review/SKILL.md",
  ".codex/instructions.md",
  ".agents/instructions.md",
  "AGENTS.md",
  "CLAUDE.md",
  "docs/AGENTS.md",
  "src/priv/voice_roles/operator.md",
  "src/lib/instructions.md",
  "src/examples/workflows/github.prompt.md",
  ".github/pull_request_template.md",
  "website/docs-app/.vitepress/config.ts",
  "website/docs-app/package.json",
  "website/docs-app/bun.lock",
  "website/docs-app/scripts/build.test.mjs",
  "website/docs-app/scripts/README.md",
  "docs/build.sh",
]) {
  test(`protected path requires review: ${path}`, () => {
    assert.equal(classifyChanges([changed(path)], ["docs", "tests", "quarantine"]), null);
  });
}

test("quarantine tags need a complete patch consisting only of literal tag edits", () => {
  const list = changed("src/browser/quarantine.d/7395.txt");
  const tagged = {...changed("src/test/example_test.exs"), patch: "@@ -1 +1,2 @@\n+  @tag :quarantine\n   test \"example\" do"};
  assert.equal(classifyChanges([list, tagged], ["quarantine"]), "quarantine");
  assert.equal(classifyChanges([tagged], ["quarantine"]), "quarantine");
  assert.equal(classifyChanges([list], ["tests"]), null);
  assert.equal(classifyChanges([{...changed("src/test/quarantine.d/8464.txt"), status: "removed"}], ["quarantine"]), "quarantine");
  assert.equal(classifyChanges([changed("src/test/quarantine.d/x.txt")], ["quarantine"]), null);
  assert.equal(classifyChanges([{...tagged, additions: 2}], ["quarantine"]), null);
  assert.equal(classifyChanges([{...tagged, patch: tagged.patch.replace(":quarantine", "quarantine: run_code()")}], ["quarantine"]), null);
  assert.equal(classifyChanges([{...tagged, patch: undefined}], ["quarantine"]), null);
});

test("an automated review cannot satisfy the human approval rule", () => {
  const automated = {
    state: "APPROVED", commit_id: head, body: `Aiur automatic review: docs at ${head}`,
    user: {id: 11, type: "User", login: "kevin"},
  };
  assert.deepEqual(reviewRefusals({...evidence, standing: [automated]}), ["human approval at current head required"]);
});
