import {strict as assert} from "node:assert";
import {test} from "node:test";
import {landingAction, resolvePolicy, reviewRefusals} from "../../src/priv/workflow_engine/review_policy.mts";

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
