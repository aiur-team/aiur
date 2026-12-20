# Loops, graphs and verification

**V1 proposal** · Start with one prompt and one way to check the result. Add a loop if a failed check can guide a repair. Add a graph when several pieces of work have different prerequisites. The examples below illustrate the design. The [experiments](#formal-verification) ran offline.

## Choose the smallest workflow

- **Prompt.** “Reproduce the bug where a player cannot fill the pouch.” If one agent can show the failing case and the observed result, stop there.
- **Loop.** “Fix the exact-fit bug and show that overfilling still fails.” The agent changes the code, checks both outcomes and uses a specific failure to guide the next edit.
- **Graph.** “Ship the transfer rule and its preview.” Once the team agrees on the expected behavior, one agent can check the arithmetic while another tests the display with a fixture. The final check needs both.

Use the project's test runner and existing CI jobs first. A coding agent may already run a [tool loop](https://www.anthropic.com/research/building-effective-agents). If the project already handles dependencies, cancellation and recovery, keep that workflow. Aiur's proposed [Workflow Engine](/components/group-workflow) would help across tools or machines.

## Workflow graph

Imagine a game with **4 coins in a chest** and **7 in a pouch** that holds 10. Moving 3 should leave 1 and 10. Moving 4 from the original chest should fail without changing either balance. Keep those examples fixed while the agents work.

Choose a check result to see which work can continue. This illustration uses sample outcomes and makes no provider calls.

<script setup>
import { ref } from 'vue'
import ParallelExample from './ParallelExample.vue'
const outcomes = [
  {
    label: 'Rule fails', rule: 'Rejects 3', display: 'Shows 10', action: 'Repair the rule',
    next: 'The pouch can hold exactly 10. Check the capacity comparison, then replay both inputs. The display fixture can stand if its inputs stay unchanged.'
  },
  {
    label: 'Stale display', rule: 'Accepts 3', display: 'Shows 7', action: 'Repair the display',
    next: 'The rule accepts the transfer. Check which revision the preview reads and replay the stale update. Keep the rule result only while its inputs still match.'
  },
  {
    label: 'Both pass', rule: 'Accepts 3', display: 'Shows 10', action: 'Check the combined build',
    next: 'Run the real transfer through the interface. Verify 1 and 10 after reload. Reset the fixture and try 4 coins. Both original balances must survive the refusal.'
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
  <div class="sample-input">Move 3 coins · Expect 1 and 10</div>
  <svg viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true"><path d="M50 0V8M25 16V8H75V16" /></svg>
  <div class="checks">
    <div :class="{fix: selected.label === 'Rule fails'}"><strong>Transfer rule</strong>{{ selected.rule }}</div>
    <div :class="{fix: selected.label === 'Stale display'}"><strong>Display fixture</strong>{{ selected.display }}</div>
  </div>
  <svg viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true"><path d="M25 0V8H75V0M50 8V16" /></svg>
  <div class="outcome" role="status" aria-atomic="true">
    <strong>{{ selected.action }}</strong>{{ selected.next }}
  </div>
</div>

Each **node** owns a result and a check. Each **edge** names a result another step needs. If the transfer arithmetic fails, repair it inside that step. Making the rule wait for the finished game would create a cycle, since the game already needs the rule. If the interface changes, review the display fixture and any results that used it.

[Build Order](/components/group-build-order) would track prerequisites. [Agent Runner](/components/group-runner) would record each attempt. [Component Tests](/components/group-testing) would keep a fixture pass distinct from a check of the installed artifact. One agent can perform all three tasks.

## When parallel work meets

**V1 proposal.** A player wants to hear a sound when a sword hits. Animation supplies timing. Combat already determines whether the swing connects. The audio worker needs that decision, even though the two tickets share no files. Choose a point in the example to see what can run.

<ParallelExample />

1. **Before editing**, [Request Intake](/components/group-intake) looks for related planned work, active owners and existing results across authorized projects. The factory puts the matches, their revisions and gaps in the worker's first brief. Similar names in another game do not justify combining tickets.
2. **When a dependency appears**, [Build Order](/components/group-build-order) records the specific result needed. Keep separate outcomes. The worker finishes independent checks first. The [Workflow Engine](/components/group-workflow) saves the wait and rechecks after registration.
3. **When evidence changes**, check the actual revision, outstanding holds, ownership and capacity. A message can prompt that check. A shared record lets a second machine find the wait even if no message arrived. Only the newly eligible step resumes.

In [70 simulated schedules][handoffs], relying on a live notification alone left 44 waits stranded. An immediate reread reduced that to eight. A later complete check of the source recovered the rest. The model assumes the PR stays ready and the source becomes available. Real provider recovery remains unverified.

## Bound the repair loop

1. **Set the limit before starting.** For example, allow one initial attempt and one repair within ten minutes. These are example limits for this task. A project's actual time, spending and permission limits take precedence.
2. **Keep the failure.** Save the exact input, revision, observed outcome and expected answer. Replay the smallest case. If success and failure alternate on identical inputs, investigate the clock, test order, resources and shared state.
3. **Change one cause.** Repair the failing step and recheck anything that consumed a changed result. If the same failure returns, the budget runs out or the requirement needs changing, stop and report what remains unresolved.
4. **Recheck before delivery.** Verify the combined revision and its required checks. A previous green commit cannot certify a new tip. Keep unrelated work moving unless it depends on the failed result.

If a worker disappears after submitting a change, check the original attempt first. In the [Agent Runner model][runner], a second reader could find no worker while the original submission was still in transit. A retry started two workers. Without a safe way to recover or deduplicate that submission, report uncertainty.

## Choose a workflow tool

Keep the Aiur interface small enough to use independently. A dependency can own an entire operation. Choose the existing tool when it already handles the failure you care about.

- **One agent session.** Use the coding harness's tool loop. For a model API that needs tools, compare Vercel AI SDK and OpenAI Agents SDK. In a scripted test, both ran four tools within two model turns. Check permissions and spending limits at each action.
- **A plan.** Start with a direct walk for waves. Graphology and graphlib both matched all nine waves across 285 tickets after sorting ties. The [median difference](https://github.com/aiur-team/aiur/blob/ed717819c0f190ad1869022f3a149b414c262eb3/docs/research/2026-12-17-reuse-options/probes/GRAPHS.md#cost-of-nine-planning-waves) was under 2 ms per warm calculation. Try a library for interactive edits or cycle analysis. A plan alone cannot authorize a start.
- **A long wait.** For a host with Postgres, try DBOS for fixed steps. For dynamic branches, try LangGraph with a persistent checkpoint. In the local study, LangGraph recovered both completed branches but repeated the code before a human wait. Reopening the same decision must recover its original [Request](/components/request).

### What a restart can repeat

In the [recovery experiment][probes] a simulated receiver accepted a write. The worker stopped before saving the reply. A new process resumed the workflow. Both DBOS and LangGraph repeated the unfinished step.

The outcome depended on which side recorded the action.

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

The last two receivers offered no way to look up a receipt. Only the experimenter could tell these cases apart. A replacement worker must resolve the original action before trying again. Keep unrelated work moving.

### When two workers see the same run

Suppose two machines both think a preview still needs publishing. Before trusting a saved result, check **which revision it belongs to**. Before sending again, check **whether the destination already accepted that publication**.

In [three local trials](https://github.com/aiur-team/aiur/blob/ed717819c0f190ad1869022f3a149b414c262eb3/docs/research/2026-12-17-reuse-options/probes/GRAPHS.md#when-two-workers-see-the-same-work), two processes shared one database. The first worker stayed alive after the destination accepted its write.

- **DBOS** started the work once. A second caller asking for revision 2 under the same ID received revision 1’s result. Reject collisions or compare the saved inputs before accepting the result.
- **LangGraph with the open-source Postgres saver** let both processes run the pending step. A shared key at the destination reduced two writes to one. A lock helped only while its connection remained open.

Use a host’s existing admission rule to avoid redundant work. [Work Claims](/components/work-claims) still needs a way to stop a superseded worker at the point of publication. These trials used one machine. A network partition remains an open test.

[Tool comparison and licenses][tools] · [Design and component owners][design] · [Engineering accounts][studies] · [Karpathy's examples][examples]

## Formal verification

Formal verification checks a precise statement under explicit assumptions. It can answer questions that would take too many individual examples to test. The statement itself still needs review.

**No extra language is required.** Start with the project's own checks. A Rust project can run [Kani][kani] as a development tool. Other projects can keep their own verifier. The factory checks which revision, property, inputs and assumptions the report covers.

**For software built with Aiur.** In a small [Dafny experiment][transfer], the verifier checked that a transfer preserves the total, respects capacity, accepts every valid move and leaves both balances unchanged on refusal. A Node consumer compared the generated JavaScript with an independent calculation on **4,051 inputs**. All agreed.

That proof covers the source method for valid starting balances. The JavaScript comparisons cover those specific inputs. A real game still needs to check storage, duplicate requests, simultaneous players and the visible result after reconnecting.

A [C version of the game rule][portable] passed 4,050 examples even after we introduced an overflow. CBMC exposed the failure at a full stack. Restricting the checker to the small inputs hid the bug again. The project can now keep that failing example in its ordinary tests.

**For Aiur itself.** [Build Order's ticket impact model][lean] counts how many tickets would become ready if one prerequisite cleared. Dropping eligibility from both the calculation and the reference allowed paused tickets to count. Lean still accepted that proof. Comparing against a separately frozen statement caught the change.

Keep the approved requirement outside the implementation agent's edit scope. Choose the check that answers the open question.

- For a rule that must hold for [lists of any length][impact], consider a small Lean reference. Compare it with the actual package on the same inputs, as [Cedar](https://github.com/cedar-policy/cedar-spec) does with Rust.
- For a Rust function, [Kani][kani] can explore every legal value of selected inputs within a declared model. A loop bound that is too small leaves the result unknown.
- For competing events, use a finite model such as [TLA+ with TLC][runner]. Replay the failing order against the real provider or store. For rendering or user experience, use a browser or a person.

## Keep main healthy

A passing retry can hide a flaky test. In an [offline comparison][lift] of 125 synthetic three-night histories, V0 proposed lifting a whole ticket's test quarantine in 14 cases where a sibling test had failed. The experiment stopped before any write. Production frequency is unknown.

Keep the original failure visible. Match each required result to the same revision, job, attempt and test selection. Require evidence for **every** test a change would release from quarantine. An unknown, skipped or missing result still needs an explanation.

[Main Branch Health](/components/main-branch-health) · [CI Diagnosis](/components/ci-diagnosis) · [PR Evidence Check](/components/pr-evidence-check) · [Merge Queue](/components/merge-queue)

[handoffs]: https://github.com/aiur-team/aiur/blob/c52fce95fb5f6f71b8c13c90aa99d30652a1b12a/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/HANDOFFS.md#test-the-race

[portable]: https://github.com/aiur-team/aiur/blob/869f7bfecb8657973780d8b6b97e264b9fc69625/docs/research/2026-12-17-reuse-options/probes/PORTABLE.md

[impact]: https://github.com/aiur-team/aiur/blob/869f7bfecb8657973780d8b6b97e264b9fc69625/docs/research/2026-12-17-reuse-options/probes/IMPACT-CHECKS.md

[probes]: https://github.com/aiur-team/aiur/blob/ed717819c0f190ad1869022f3a149b414c262eb3/docs/research/2026-12-17-reuse-options/probes/GRAPHS.md

[tools]: https://github.com/aiur-team/aiur/blob/ed717819c0f190ad1869022f3a149b414c262eb3/docs/research/2026-12-17-reuse-options/WORKFLOW-TOOLS.md

[design]: https://github.com/aiur-team/aiur/blob/ed717819c0f190ad1869022f3a149b414c262eb3/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LOOPS.md

[studies]: https://github.com/aiur-team/aiur/blob/ed717819c0f190ad1869022f3a149b414c262eb3/docs/research/2026-12-17-reuse-options/LOOP-SOURCES.md

[examples]: https://github.com/aiur-team/aiur/blob/ed717819c0f190ad1869022f3a149b414c262eb3/docs/research/2026-12-17-reuse-options/KARPATHY.md

[runner]: https://github.com/aiur-team/aiur/blob/204376a2436090faf092629ca60eb8ffb1de93f0/docs/research/2026-12-17-reuse-options/probes/RUNNER.md

[transfer]: https://github.com/aiur-team/aiur/blob/204376a2436090faf092629ca60eb8ffb1de93f0/docs/research/2026-12-17-reuse-options/probes/TRANSFER.md

[lean]: https://github.com/aiur-team/aiur/blob/7d439b730386fd73a7b2a322912acb2931861850/docs/research/2026-12-17-reuse-options/probes/FORMAL.md#can-a-passing-proof-drift

[kani]: https://github.com/aiur-team/aiur/blob/7d439b730386fd73a7b2a322912acb2931861850/docs/research/2026-12-17-reuse-options/probes/FORMAL.md#kani-and-the-actual-rust-function

[lift]: https://github.com/aiur-team/aiur/blob/204376a2436090faf092629ca60eb8ffb1de93f0/docs/research/2026-12-17-reuse-options/probes/LIFT.md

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
