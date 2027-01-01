# Find the work that a blocked ticket still has

A ticket has two steps. `integration` is paused. `fixture` needs nothing from it. May you help? Ask [`decide`](../src/decide.ts), and do not guess from the pause.

## Try it

Run this from the root of a trusted checkout with Node 24.2 or later. It only prints. It reads no tracker and changes nothing.

```bash
node --input-type=module-typescript <<'EOF'
import { decide, type Snapshot } from './components/group-tickets/src/decide.ts'

type Evidence = Snapshot['evidence']
const integration: Evidence['steps'][number] = { id: 'integration', paused: 'owner tests the device', prerequisiteCoverage: 'complete', prerequisites: [] }
const fixture: Evidence['steps'][number] = { id: 'fixture', prerequisiteCoverage: 'complete', prerequisites: [{ id: 'format', delivered: true }] }
const evidence: Evidence = {
  complete: true, closed: false, confirmedLaunch: true, attempt: 'waiting', owner: 'self', ready: true, automatic: false,
  granted: true, competingOffer: false, labels: [], steps: [integration, fixture], children: [], prs: [], proof: null,
}
const unknown = [{ id: 'format', delivered: null }]
const pull = { id: '7', head: 'H1', base: 'B1', state: 'review' } as const

const cases: Record<string, Partial<Evidence>> = {
  'A paused step beside a free one': {},
  'B only the paused step': { steps: [integration] },
  'C unknown delivery for fixture': { steps: [integration, { ...fixture, prerequisites: unknown }] },
  'D unknown delivery for integration': { steps: [{ ...integration, prerequisites: unknown }, fixture] },
  'E review is pending': { prs: [pull] },
}
for (const [name, change] of Object.entries(cases)) {
  const { action, reason, runnable, eligible, coverage } = decide({ ref: 'R/1', revision: 'r1', generation: 'g1', scope: 'R', atMs: 10, evidence: { ...evidence, ...change } })
  console.log(name + '\n ', JSON.stringify({ action, reason, runnable, eligible, gaps: coverage.gaps }))
}
EOF
```

It prints:

```text
A paused step beside a free one
  {"action":"attach","reason":"resume current attempt","runnable":["fixture"],"eligible":true,"gaps":[]}
B only the paused step
  {"action":"none","reason":"all remaining steps held","runnable":[],"eligible":false,"gaps":[]}
C unknown delivery for fixture
  {"action":"none","reason":"all remaining steps held","runnable":[],"eligible":null,"gaps":["prerequisite:format"]}
D unknown delivery for integration
  {"action":"attach","reason":"resume current attempt","runnable":["fixture"],"eligible":true,"gaps":["prerequisite:format"]}
E review is pending
  {"action":"none","reason":"await checks or review","runnable":["fixture"],"eligible":false,"gaps":[]}
```

## Read the answer

Read `action` first. `runnable` only lists steps without a pause, an open prerequisite or another hold. The owner, a missing fact or an open PR can still stop the ticket.

Here `owner: 'self'` is the worker that already has the ticket. If someone else has it, give `owner: 'other'`, and A gives `none` too.

- **A, work is left.** `attach` means that the current owner goes on with `fixture` in the same attempt. The pause stays, and it holds only `integration`. Do not lift it to get work.
- **B, blocked.** Nothing is left beside the pause. Wait for the person who set it.
- **C, unknown is not done.** `delivered: null` says that nobody could confirm `format`. So `fixture` is held too, and `eligible` is `null`: not yes and not no. Get the fact from the owner of `format`. Do not write `true` because it is probably finished.
- **D, the same gap in another place.** It belongs to `integration`, so `fixture` can still go on. The gap stays in the answer.
- **E, do not build it again.** Say PR 7 has the fixture and waits for its review. `fixture` is still in `runnable`, but `action` is `none`. A second implementation would compete with the PR. `decide` does not know which step a PR covers, so it waits for any PR in review without an open finding. Wait for the checks or the review.

The answer is a preview. It claims nothing and starts nothing. Read fresh facts and check your own right again before you act.

## Limits

The ticket, its steps and PR 7 are made up. Only `decide` is real. The example cannot show that a tracker reported the right facts, or that a pause in it is current.
