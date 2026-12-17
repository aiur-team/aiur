<!--@include: ../../../docs/research/2026-12-15-aiur-v1-component-review/ROADMAP.md-->

## Start the pilot

Share the [one-page agent handoff](https://github.com/aiur-team/aiur/blob/645c1423c847a45474dec9c48b78c1e5142116eb/V1.md) with the issue number and the person who needs the result. It includes a prompt, the full plan and the sequence from request to verification.

From the reviewed checkout with Node 24, read the order and open a brief.

```sh
node docs/v1.mts pilot
node docs/v1.mts 9061
```

Start with [one reservation](/components/group-runner#ticket-examples). Freeze the control and evidence rules in parallel. Test delivery and recovery next. [Follow the six-ticket example](https://github.com/aiur-team/aiur/blob/645c1423c847a45474dec9c48b78c1e5142116eb/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/PILOT.md).

The plan does not assign work. The first supervised handoff still needs a provider that can prove what happened to the original worker after the caller disappeared.

## Audit totals

<script setup>
import ReuseTable from '../components/ReuseTable.vue'
import Totals from '../components/Totals.vue'
</script>

<Totals />

[Filter the matrix](/components/matrix) · [Explore dependencies](/components/graph) · [Compare the factories](/v1/benchmark)

## Reuse options

Find a package, native feature or outside factory before opening a new implementation ticket. Select a component for the evidence, tradeoffs and the test that would justify replacing its dependency.

**Direct** estimates engineering days for a first useful task with the code Aiur owns. **Reuse** estimates the same task with the first listed alternative. For Keep or Build, that comparison shows the cost of the alternative we would decline.

**Saved** compares the lower estimates, then the upper estimates. Negative values mean extra work. For example, 3–5 direct and 2–4 with reuse gives +1 / +1. These are planning scenarios. Do not add overlapping estimates or deduct them from the pilot budget.

Adopt uses a tool as supplied. Wrap keeps a small adapter. Bridge tests a replaceable dependency. Native uses the host platform. Keep preserves existing work. Build implements the missing rule.

[Sources and experiments](https://github.com/aiur-team/aiur/tree/fe467b67e4ccc48b1b857fbc4616d2f00354799e/docs/research/2026-12-17-reuse-options) · [Cost of replacing a prototype](https://github.com/aiur-team/aiur/blob/fe467b67e4ccc48b1b857fbc4616d2f00354799e/docs/research/2026-12-17-reuse-options/REPORT.md#cost-of-replacing-a-prototype)

<ReuseTable />

[Compare the proposed volunteer runner](/v1/architecture#volunteer-agents) · [Full implementation matrix](/components/matrix)
