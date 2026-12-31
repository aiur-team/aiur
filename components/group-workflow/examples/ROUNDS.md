# Review the next head

An independent reviewer finds F1 and F2 on H1, saves a complete report and
stops. F1 was posted. F2 stayed a draft when the writer pushed H2. H2 fixes
only F1. A green build and a reply still leave F2 open. H3 fixes F2, retests
both fixes and earns one new review of the whole change.

## Give Workflow one complete read

Call `reviewRound(input)` from `@aiur/group-workflow/round` with a trusted
`ReviewInput`. Use a webhook or catch-up event only to request a fresh read.

- Supply the approved graph, available workers and verified prerequisite
  receipts for this head. `advance` checks independence, including family
  separation when required. The host verifies actual identities and routes.
- `approved` is the verified writer handback. `current` is the corresponding
  authorized read now, or `null` on loss of access. Match the entire target,
  including the notice, grant generation, policy definition and PR.
  Use a contribution digest independent of base movement for `change`.
  Bind `feedback` to every required review, comment, thread, edit and
  disposition. Refresh both proofs after a change.
- Keep the approved round number and the complete ordered `previous` ledger
  under one version. Include each earlier handoff, change and original Runner
  attempt with its confirmed stop and final report. Retain every actionable
  finding, including late human feedback. Group observations and answers by
  the originating round. Use stable IDs and exact content revisions. Set
  `complete` only after reconciling retained evidence with all current pages.
  Partial reads, unknown origin and uncertain stop must hold.
- A `posted` observation needs the publisher's verified comment and thread.
  Only use `draft` when confirmed unposted. Reconcile a lost reply against the
  original post before doing anything else. Keep unresolved edits and missing
  posts visible to the owner. Never repost on another head.
- Verify each fix's commit and test evidence on the current head. A current
  dispute on F1 needs human judgment even if F2 is unanswered or its fix
  is stale, in any earlier round. Check the entire ledger first. An unknown
  finding or uncertain post holds the read. A stale dispute cannot escalate.
  Only supply `adjudicated` with a checked decision from the authorized
  human for that finding, revision and head. Neither a general approval
  nor a closed thread settles an objection.

## A dispute when Tickets has withheld a new notice

Suppose the writer disputes F1 on H2 while H1's F2 remains actionable.
Tickets can withhold the new `requestReview` notice. If a complete authorized
read confirms its absence, set `target.notification` to `null` in both the
approved and current snapshots. Keep the actual saved notice in every prior
handoff. Recheck eligibility, the grant, all reports, stops and observations.
An uncertain read or missing permission still holds. Never infer eligibility
or absence from a withheld response alone.

For that verified dispute, `reviewRound` returns
`{ status: 'human', reason: 'disputed' }` without a key.
Ask the authorized human to judge it. Even
after all findings are settled, a first or repeat review needs the exact
saved current notice from Tickets. Refresh both snapshots before retrying.

## Reserve once

Only `ready` includes a handoff. Keep the first run intact. For the approved
new round use `handoff.key` as the opaque `Run.id` with the pinned definition,
the verified prerequisites for this head and no prior review attempt. Create
once or load the existing run. Never reset it on a restart or ready toggle.

Call `resumeStep` from `@aiur/group-workflow/instance`. Compare the expected
run version and fresh owner inputs together when saving. Persist the retry
debit with the replacement attempt. Recheck the complete handoff, current
Tickets grant and dispatch guards at admission. For a start offer use its
key for both Runner's reservation key and coordinated child under the exact
work claim. Bind the full approved input and limits. Only a first admission
counts. An uncertain result keeps its attempt and deadline.

## Try the installed pair offline

Use a trusted checkout and the [Node 24 check tools](../../../TESTING.md#check-a-package).
Change only the four source imports in a disposable copy of the fixture.

```sh
(
  set -eu
  out=$(mktemp -d)
  app=$(mktemp -d)
  node scripts/packages/pack.mts "$out" group-workflow group-runner
  sed -E "s#'\./(graph|instance|round)\.ts'#'@aiur/group-workflow/\1'#g
          s#'\.\./group-runner/src/attempt\.ts'#'@aiur/group-runner/attempt'#g" \
    components/group-workflow/round.test.ts > "$app/round.test.mts"
  cd "$app"
  printf '%s\n' '{"private":true,"type":"module"}' > package.json
  npm install --offline --ignore-scripts --no-audit --no-fund "$out"/*.tgz
  node --test round.test.mts
)
```

The fixture uses real SQLite reservation and admission with simulated
Tickets notices, authority, storage, reports, stops and delivery. Its finite
comparison covers the prefixes of five distinct arrivals.
The [BO-19 model](../../../docs/formal/BO-19.mts)
checks ordinary retries separately. Neither proves live stop, publication,
fresh session isolation, storage durability or permission to launch or merge.
