<!--@include: ../../../docs/research/2026-12-15-aiur-v1-component-review/ROADMAP.md-->

## Start the pilot

Share the [one-page agent handoff](https://github.com/aiur-team/aiur/blob/v1/V1.md) with the issue number and the person who needs the result. It includes a prompt, the full plan and the sequence from request to verification.

Use Node 24 and the independent `v1` branch. The checks run without installing V0, starting services or contacting a provider. Use the [V0 archive](https://github.com/aiur-team/aiur/tree/archive/v0-be8676b3) to look up a specific earlier behavior.

```sh
git clone --branch v1 --single-branch --depth 1 https://github.com/aiur-team/aiur.git aiur-v1
cd aiur-v1
node docs/v1.mts pilot
node docs/v1.mts BO-01
node docs/v1.mts 9061
node docs/v1.mts reuse 9061
node docs/v1.mts handoffs
node --test checks/*.test.mjs
```

Start with [one reservation](/components/group-runner#ticket-examples). Keep the direct comparison inside Agent Runner. Review [both implementation options](/components/group-runner#reuse-options) before selecting one. Then take [Request](/components/request) and [Message Delivery](/components/message-delivery) in turn.

[Read the pilot and creator review test](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/PILOT.md#first-product-test).

Choose [one provider route](/v1/providers) per caller. The [Claude App Server](/v1/aiur-claude) is an existing standalone companion. Its proposed move into the monorepo and the [Neon follow-up](https://github.com/aiur-team/aiur/issues/9354) are outside the original 285 tickets. Neither blocks the first reservation.

The plan does not assign work. The first supervised handoff still needs a provider that can prove what happened to the original worker after the caller disappeared.

## Choose one component

[Find the smallest useful job for each component](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/INDEPENDENT.md).

In the V1 plan, 49 jobs use supplied inputs, 23 need an external service, host or device and 6 need another capability or a compatible substitute. The graph also shows dependencies for later integration tests.

[Phone App](/components/phone-app) and [Watch App](/components/watch-app) are the [last optional features](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md#defer-phone-and-watch). Skip both unless a mobile review needs them. Only the report covering all components waits for both.

## Reuse without rebuilding

In the V1 checkout run `node docs/v1.mts reuse BO-48`. Replace BO-48 with a component ID, plan ID or GitHub issue number. The reader shows what works, what is missing and how to open a source file at the [V0 checkpoint](https://github.com/aiur-team/aiur/tree/archive/v0-be8676b3). Fetching a file or opening a separate reference checkout is optional.

For the [dashboard](/components/dashboard#reuse-options), use the [source map](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/V0-REUSE.md#dashboard) to compare the shipped interactions with the reusable packages.

| What to preserve | Where to start | A change that would break it |
| --- | --- | --- |
| Build opens on Timeline | [Build UI](/components/build-activity-board#reuse-options) | Taking the embedded default opens List and enables different Kanban columns. |
| A dialog belongs to its selected repository | [Ticket Details](/components/ticket-details#reuse-options) | A late answer for ticket 42 in another repository replaces the current selection. |
| Viewing a page costs no GitHub calls | [GitHub Access](/components/github-access#reuse-options) | Mounting a view starts polling instead of showing the saved result and its age. |
| Retrying a message preserves the draft | [Conversation](/components/conversation-widget#reuse-options) | An uncertain send clears a draft somebody just retyped. |

Test the affected behavior with the smallest relevant fixture. Inspect the archived example when useful. V1 needs no V0 test suite.

## Audit totals

<script setup>
import ReuseTable from '../components/ReuseTable.vue'
import Totals from '../components/Totals.vue'
</script>

<Totals />

<span class="guide-links">[Filter the matrix](/components/matrix) [Explore dependencies](/components/graph) [Compare the factories](/v1/benchmark)</span>

## Reuse options

**All 78 decisions are open.** Select a component to compare both paths and the test that could rule one out. Each approach preserves the [Aiur package and product interfaces](/v1/architecture#interfaces). Recommendations help narrow the comparison. They confer no approval.

Filter by Bash scope to find whole Unix commands, individual operations or a retained entry. Search for TypeScript or Rust to find primary implementations. [See how the languages compare](/v1/architecture#implementation-languages). Expanded packaging and new platform support need separate estimates.

**Direct** estimates engineering days for a first useful task with the code Aiur owns. **Reuse** estimates the same task with the first listed alternative, which may be a library, service or native tool. Additional candidates describe other ways to use the component. Price a different route against the same example before choosing it.

**Saved** compares the lower estimates, then the upper estimates. Negative values mean extra work. For example, 3–5 direct and 2–4 with reuse gives +1 / +1. These are planning scenarios. Do not add overlapping estimates or deduct them from the pilot budget.

Adopt uses a tool as supplied inside the Aiur package. Wrap translates its interface. Bridge tests a replaceable dependency. Native uses the host platform. Keep preserves existing work. Build implements the missing rule.

[Sources and experiments](https://github.com/aiur-team/aiur/tree/ed717819c0f190ad1869022f3a149b414c262eb3/docs/research/2026-12-17-reuse-options) and [Cost of replacing a prototype](https://github.com/aiur-team/aiur/blob/ed717819c0f190ad1869022f3a149b414c262eb3/docs/research/2026-12-17-reuse-options/REPORT.md#cost-of-replacing-a-prototype)

Try **Vercel AI SDK** to follow one session. Agent Runner calls the model. Usage Ledger reads the recorded usage once. Searching **OpenAI Agents SDK** also finds the optional Executor, which can request a handoff in an existing session, and Voice Conversation, which can use the separate Realtime interface.

<ReuseTable />

[Compare the proposed volunteer runner](/v1/architecture#volunteer-agents) and [Full implementation matrix](/components/matrix)
