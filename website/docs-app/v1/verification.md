# Loops, graphs and verification

Start with one request and a way to check the result. These interactive examples illustrate the V1 design. They use sample outcomes and make no provider calls.

## Choose the smallest workflow

- **One prompt** can reproduce a bug. Ask the agent to show what happens when a player fills a pouch exactly.
- **A loop** lets the agent use a failed check to guide a repair. Fix the transfer and retry the same case.
- **A graph** shows which steps depend on each other. Test the transfer rule and the display in parallel, then check both in the game.

For a rule that must hold across many possible inputs, consider [formal verification](#formal-verification).

## Workflow graph

A chest holds **4 coins**. A pouch holds **7 out of 10**. Moving 3 should leave 1 in the chest and 10 in the pouch. Moving 4 from the original chest should fail and leave both balances unchanged.

Choose a result to see which step needs attention.

<script setup>
import { ref } from 'vue'
import ParallelExample from './ParallelExample.vue'
import TransferChecks from './TransferChecks.vue'
const outcomes = [
  {
    label: 'Rule fails', rule: 'Rejects 3', display: 'Shows 10', action: 'Repair the rule',
    next: 'The pouch can hold exactly 10. Check how the rule compares the total with capacity, then try both transfers again.'
  },
  {
    label: 'Stale display', rule: 'Accepts 3', display: 'Shows 7', action: 'Repair the display',
    next: 'The rule accepts the transfer. Check whether the display reads the balance before or after the move.'
  },
  {
    label: 'Both pass', rule: 'Accepts 3', display: 'Shows 10', action: 'Check the combined build',
    next: 'Move 3 coins in the game and reload. Expect 1 and 10. Start over and try 4 coins. The balances should stay at 4 and 7.'
  }
]
const selected = ref(outcomes[0])
const replays = [
  ['No protection', 2, 2, 'Duplicate'],
  ['Receiver remembers the action', 2, 1, 'Confirmed'],
  ['Intent saved, stopped after sending', 1, 1, 'Unknown'],
  ['Intent saved, stopped before sending', 0, 0, 'Unknown']
]
</script>

<div class="transfer-example">
  <div class="choices" role="group" aria-label="Example check result">
    <button v-for="item in outcomes" :key="item.label" type="button" :aria-pressed="selected.label === item.label" @click="selected = item">{{ item.label }}</button>
  </div>
  <div class="sample-input">Move 3 coins and expect 1 and 10</div>
  <svg viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true"><path d="M50 0V8M25 16V8H75V16" /></svg>
  <div class="checks">
    <div :class="{fix: selected.label === 'Rule fails'}"><strong>Transfer rule</strong>{{ selected.rule }}</div>
    <div :class="{fix: selected.label === 'Stale display'}"><strong>Display check</strong>{{ selected.display }}</div>
  </div>
  <svg viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true"><path d="M25 0V8H75V0M50 8V16" /></svg>
  <div class="outcome" role="status" aria-atomic="true">
    <strong>{{ selected.action }}</strong>{{ selected.next }}
  </div>
</div>

A passing display check uses sample balances. It still needs a real transfer in the combined game. Changing the transfer format means checking the display again.

## When parallel work meets

A creator asks for a sound when a sword hits. Animation supplies timing and combat decides whether the swing connects. The audio agent can prepare the sound while waiting for combat’s decision. Select a stage to see what happens next.

<ParallelExample />

1. **Find the owner.** [Request Intake](/components/group-intake) looks for related tickets and active agents before anyone writes another hit detector.
2. **Save the wait.** [Build Order](/components/group-build-order) links the sound to the exact hit event. Save the finished clip and its checks. Only the wiring waits.
3. **Resume once.** An update prompts [Workflow Engine](/components/group-workflow) to check the current change, permissions and remaining blockers. After a missed update, another machine can check the same saved wait.

## Bound the repair loop

Agree on the limit before starting. For example, allow one repair within ten minutes. Save the input, expected result, observed failure and code version. Change one cause, rerun the failing case and check affected steps together.

Stop when the same failure returns or the limit is reached. If the result alternates on unchanged inputs, investigate test order, timing and shared resources.

## Choose a workflow tool

Use your coding agent’s built-in loop for one short task. Add a saved workflow when you need to resume after a long review or a change of machine. Keep prior results only while their inputs match.

### What a restart can repeat

A worker sends a change and loses its connection. What happens if another worker tries to finish? These examples show why the destination’s record matters.

<table class="replays" aria-label="Outcomes after a worker restart">
  <thead>
    <tr><th scope="col">Protection</th><th scope="col">Sends</th><th scope="col">Accepted writes</th><th scope="col">Outcome</th></tr>
  </thead>
  <tbody>
    <tr v-for="[rule,sends,writes,result] in replays" :key="rule">
      <th scope="row">{{ rule }}</th>
      <td><span aria-hidden="true">Sends</span>{{ sends }}</td>
      <td><span aria-hidden="true">Writes</span>{{ writes }}</td>
      <td><span aria-hidden="true">Outcome</span>{{ result }}</td>
    </tr>
  </tbody>
</table>

In the last two cases, the worker saved its plan but has no confirmation. Only the destination knows whether the write happened. Look up the original receipt before sending anything again.

### When two workers see the same run

A second machine can recover the original [attempt](/components/group-runner#recovery). Check the revision, the current [work claim](/components/work-claims) and whether the destination already accepted that version. If the answer is unknown, pause publication and keep independent checks moving.

## Formal verification

A proof can show that coins never disappear. That alone would also pass a game that refuses every transfer. Require valid moves to succeed and rejected moves to leave both balances unchanged.

The proposed [Component Tests](/components/group-testing#proposed-skill) skill `/aiur-component-test formal` uses the same procedure for Aiur and your project. Keep the rule, checker and limits in your repository. Start with a passing example and a failure. Add a formal check only for a remaining risk or a project requirement.

### What does this build prove?

Your game allows a stack of up to **65,535 coins**. It requires three checks on this release. Choose a sample report to see which result still needs attention.

<TransferChecks />

The project sets the requirements. A narrower proof cannot replace a required check. A missing optional check can stay open while the work continues. [PR Check](/components/pr-evidence-check#proposed-skill) matches the current revision, producer and attempt.

### Choose a check

- **Ordering.** Can two players collect the same coins after a reconnect? Replay events in TypeScript. For interleavings you cannot settle, check a small [TLA+ model with TLC](https://lamport.azurewebsites.net/tla/tools.html). Repeat the failing order against the store.
- **Arithmetic.** For Rust, [Kani](https://model-checking.github.io/kani/) checks the function under explicit limits. For a rule over lists of any length, [Lean](https://lean-lang.org/) can prove a reference calculation. Compare the packaged result separately.
- **Host behavior.** Test Bash commands in a real shell. Check what changed, which process ran and what survived a restart. Keep your existing project tools when they answer the question.

Challenge the checker itself. For the original pouch, allow a fourth coin by mistake. A TypeScript checker trying `number` values only from −3 to 3 misses that bug. Include both `3` and `4` and confirm the bad version fails.

## Keep main healthy

A passing retry can hide a flaky test. Keep the first failure, match checks to the current commit and verify each affected test before removing a quarantine. Flag missing results separately.

### Which action used GitHub?

Open a saved [Dashboard](/components/dashboard) view while a worker syncs. [GitHub Access](/components/github-access) records one request. Check what started it.

- **Pass** if the planned sync ran independently and the view queued no work.
- **Fail** if opening the view triggered the sync, even on the same worker at the same cost.
- **Unverified** if you only have the shared total. Isolate the view or follow the request back to its source.

A failed job stays failed while you investigate the cause.

[Branch Health](/components/main-branch-health) tracks repeated failures. [CI Diagnosis](/components/ci-diagnosis) helps find a cause. [PR Check](/components/pr-evidence-check) checks the current change before it reaches the [Merge Queue](/components/merge-queue).

<style scoped>
.transfer-example {
  margin: 1.5rem 0;
  padding: clamp(12px, 3vw, 24px);
  border: 1px solid var(--aiur-line);
  border-radius: 16px;
  font-size: .94rem;
  line-height: 1.5;
}
.choices, .checks { display: flex; flex-wrap: wrap; gap: .5rem; text-align: center; }
.choices button, .checks > div {
  flex: 1 1 0;
  padding: .65rem .4rem;
  color: var(--vp-c-text-1);
  background: var(--aiur-surface);
  border: 1px solid var(--aiur-line);
  border-radius: 9px;
}
.choices button { font-size: .86rem; font-weight: 600; min-height: 44px; }
.choices button:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 3px; }
.choices button:hover, .choices button[aria-pressed="true"], .checks .fix {
  border-color: var(--aiur-accent);
  background: var(--vp-c-brand-soft);
}
.sample-input {
  margin-top: 1.35rem;
  font: .83rem/1.5 var(--vp-font-family-mono);
  text-align: center;
}
.transfer-example svg { display: block; width: 100%; height: 1.65rem; }
.transfer-example path { stroke: var(--aiur-accent); vector-effect: non-scaling-stroke; stroke-width: 1.5; fill: none; }
.transfer-example strong { display: block; color: var(--vp-c-text-1); }
.outcome { border-top: 1px solid var(--aiur-line); padding-top: 1rem; }
.outcome strong { margin-bottom: .25rem; }
.replays td { text-align: center; }
.replays td span { display: none; }
.replays tbody th { font-weight: 500; background: transparent; }
@media (max-width: 600px) {
  .replays, .replays tbody { display: block; }
  .replays thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .replays tbody tr {
    display: grid;
    grid-template-columns: 1fr 1fr 1.4fr;
    border: 1px solid var(--aiur-line);
    margin-bottom: .65rem;
    border-radius: 10px;
  }
  .replays tbody th { grid-column: 1/-1; text-align: center; padding: .6rem; border: none; }
  .replays tbody td { padding: .5rem .2rem; border: none; border-top: 1px solid var(--aiur-line); }
  .replays td span { display: block; color: var(--vp-c-text-2); font-size: .8rem; }
}
</style>
