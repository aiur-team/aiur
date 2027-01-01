# Check one maintainer assignment after a restart

The trusted lead runs this Node 24 example on one machine. Keep its SQLite file in a private directory and retain the returned location separately. Call `createDesk(file, repoId)` **once** for a new checkout authority. Always use `openDesk(location)` on resume. If the journal is missing, replaced or unavailable, stop and reconcile with the original lead. Creating a replacement would discard the outstanding reservations.

Use an opaque recipient ID and operation ID. Supply the entire set of canonical, repository-relative file names, resolving aliases before reservation. Pin the full lowercase GitHub commit ID and the SHA-256 digest of the expected task packet. Save the complete [acquisition request](desk.mts) (`task`) privately before reserving. Keep the returned assignment with it. Keep the packet text, account details, machine names, evidence and journal path private.

```ts
import { openDesk } from './desk.mts'
import { prepareExpected } from './peer.mts'

const desk = openDesk(location)
const assignment = desk.reserve(task)
if (typeof assignment === 'string') throw new Error(assignment)

const expected = prepareExpected(task, assignment, desk)
if (!expected) throw new Error('Hold and reconcile the original operation')
```

On restart, reopen the same desk and call `prepareExpected` with the saved request and assignment. It uses `desk.reservation(task)` to check the original receipt, including the lease length and prior generation, and requires a live, reserved delivery. As at reservation, paths are compared as a set. The desk records its clock reading as usual. No new claim or acknowledgement is made.

The recipient compares the delivered record field by field with the independently expected task and the live reply. Recompute `assignmentDigest(expected)` from the expected fields. It hashes UTF-8 JSON for the ordered array `["desk-v1", journal, repoId, workKey, op, holder, scopes, base, packetDigest, generation, expiresAtMs]` using SHA-256. Scopes are unique and sorted. Require the matching journal, current generation, original deadline in milliseconds, a live lease and the expected delivery status. A digest identifies content. It cannot authenticate a sender, establish freshness or authorize a write.

1. After the intended recipient confirms delivery, the lead calls `desk.acknowledge(assignment)`. If the reply was lost, look up the original operation before doing anything else. Repeating a reservation can return an expired historical record.
2. The lead records the acknowledged worker's return using `desk.returnEvidence(assignment, evidenceDigest)`. Only after checking the evidence, checkout and stopped worker should the lead call `desk.release(assignment, evidenceDigest)`. Both calls require the same lowercase SHA-256 reference. A successful handback can be replayed without changing a successor.
3. For an unanswered, expired or otherwise uncertain handoff, inspect the checkout, preserve unfinished changes and confirm the worker has stopped through an independent trusted source. Only then call `desk.reconcile(assignment, { workerStopped: true, checkoutChecked: true, digest })` with the SHA-256 reference to that evidence. Unknowns leave the hold in place. A successor needs a new operation and the last generation as `expectedGeneration`.

The lead authenticates callers and checks evidence outside the journal. SQLite serializes claim and delivery decisions together. Real Work Claims handles acquisition and live release. Expiry ends the lease while unresolved checkout paths stay blocked. This example cannot fence a remote publisher, stop a worker, coordinate independent journal copies or detect a backup restored over the same identity.

## Plan from the same desk

Call `const { outstanding, generation } = desk.snapshot()` inside the lead's scheduling decision. This reads every unresolved delivery at one desk time, including work another caller reserved without sending a notice. Use the entire set of held scopes, including those with a non-ticket work key. Keep operations and this view private.

Each row gives the work key, operation, scopes, generation, expiry, packet digest, delivery status and whether its lease was live at that instant. Reserved, acknowledged and returned deliveries all occupy their paths. An expired lease still occupies them until reconciliation. Only a successful release or reconciliation removes the row.

Use `generation(task.workKey)` from that same read as the expected prior generation. It is a decimal string, initially `'0'`, and survives handback. The desk checks it again at reservation. A snapshot cannot grant work or replace a live check. If the clock or journal fails, stop and reconcile. Never substitute an empty list.

## Check the assignment from another machine

`peer.mts` asks, compares and acknowledges without a custom script. Both maintainers copy single lines over a channel that they already trust. The journal stays with the lead.

The lead sends `expected` privately. The worker saves it unchanged as `expected.json`. The helper takes `priorGeneration` from the saved request and `generation` from the matching delivery. Never reconstruct either from the reply.

1. The worker runs `node components/work-claims/examples/peer.mts worker expected.json 600000` and leaves it open. It prints one request with a random challenge.
2. The lead checks who sent that line. Then the lead runs `node components/work-claims/examples/peer.mts lead location.json peer-1` with the line on standard input, and returns the printed reply. The last argument is the authenticated recipient, never a name from the message.
3. The worker enters the reply on the standard input of the same process. A match prints one receipt and exits 0. Anything else exits 2 with `Hold`.
4. The lead passes the receipt to the same `lead` command, which acknowledges the delivery. This records only that the authenticated holder says it matched and accepts. The lead keeps no list of issued challenges, so it never proves that the exchange took place. Tell the worker. The `lead` command reads until the end of its input and has no time limit.

The request lives only in the worker process. It accepts one reply, for at most ten minutes. After a restart, ask again. A line for another request is ignored. A different field, status, digest or generation closes the request. The worker charges the whole round trip against the lease, using the larger of its date and its steady timer. The two machines can disagree about the date. A clock that was set back and a sleep in the same window can still hide time.

A match shows agreement at the moment of the lead's lookup. Before allowing edits, independently check the live ticket and branch, and confirm the receipt's operation and digest against the current acknowledged assignment with `desk.lookup(assignment.op)`. A match does not prove who sent a line, renew the lease, or allow an edit or a publication. Check again before a later protected step.

If the worker needs another file, stop and preserve the checkout. After checking the stopped worker and releasing or reconciling the old assignment, approve the revised scope, regenerate the packet and reserve a new operation. Run the same check with the new pair of records and a fresh challenge. The first assignment gives 0 → 1 and the next gives 1 → 2. Keep a private record of each attempt and any manual intervention.

## Return the work with a report

`handoff.mts` reads one known maintainer checkout and prints a report with its SHA-256 for `returnEvidence`. It changes nothing and makes no network request. Use it only for a trusted checkout. A Git filter in the checkout's configuration or a submodule gives a hold before Git could start a command.

The worker keeps `evidence.json` private. `assignment` is the complete delivered record with its digest. Use `null` for anything that was not done or read.

```json
{
  "assignment": { "...": "the delivered record" }, "branch": "work/42", "helpers": "stopped",
  "upstream": { "repoId": "R", "ref": "refs/heads/work/42", "head": "<commit from the server>", "observedAtMs": 1800000000000 },
  "checks": { "component": { "head": "<tested commit>", "clean": true, "passed": true }, "hosted": null }
}
```

1. Commit and push. Read the branch from the server with `git ls-remote origin refs/heads/work/42` and enter the repository ID, the full ref, that commit and the current time in milliseconds. A reading of another repository or branch stays unknown, also for the same commit. A local tracking branch does not show a push.
2. Stop every helper, server and test process that you started. Only then enter `stopped`. List each required check, also one that did not run.
3. Run `node components/work-claims/examples/handoff.mts evidence.json <checkout>`. Send the printed line to the lead. After any further edit, collect the evidence again.
4. The lead repeats the command with its own evidence and its own clean checkout of the same commit. Equal content gives the same digest. The desk accepts one digest for each return and no replacement. Share a report with open points for review, resolve them, and only then let the lead call `desk.returnEvidence(assignment, digest)` with the final digest.

`open` lists what is not done or not known. The report still prints, so a partial return stays honest. A check counts only for the exact commit without uncommitted changes. A server reading counts for ten minutes. Edits outside the assignment appear as counts without names. Ignored files are reported only for assigned paths. Another branch, a missing base, any Git warning, a file name that is not valid UTF-8 or a checkout that changes while it is read gives `Hold` and exit code 2.

Everything with `Reported` in its name repeats the worker. An empty `open` list, a clean checkout or a recorded return does not show that the worker stopped or that the work is correct. Before `desk.release`, the lead checks the source, the scope, the tests and the stopped worker independently.

## Read the hosted result instead of typing it

`observed.mts` prints the same report, but reads the branch and the hosted `V1 verification` check from GitHub. Use it for an open pull request of a maintainer into `v1`, from a trusted checkout of `v1`. The worker saves the delivered assignment record in a private file and states only whether its helpers stopped.

```sh
node components/work-claims/examples/observed.mts assignment.json work/42 <PR number> <checkout> stopped
```

It needs a signed-in `gh` and sends GET requests only. It reads everything twice and never runs code from the pull request. The lead repeats the command from its own trusted copy and checkout, and compares the digest.

- **`passed` or `failed`** comes from the newest attempt for this exact commit. The pinned V1 workflow, its run, its job and the published check must agree on their IDs, and each finished with a normal conclusion. GitHub must link the run and the check to exactly this pull request, with the same head and the same base on `v1`. The author of the pull request must have started the run. A maintainer can rerun it.
- **`check hosted unknown`** covers a pending, cancelled, missing or partial result, also of an earlier attempt that still runs, and an older run that was started again next to a newer one. It covers a missing link or a second linked pull request. It also covers a check with the same name from another app or workflow, and a run whose attempts do not each show one job. Look again later, or ask the lead.
- **`Hold`** means that the pull request, its author or its branch does not match, GitHub did not answer, your last commit is not pushed, the reading took ten minutes or more, the `.github` folder is not the same at the assigned base, the base of the pull request and the head, or something changed during the reading. A push, a rerun and a move of the base are changes. GitHub removes the link after a merge, so run it while the pull request is open.

The report names only the hosted check. Send the results of local checks separately, as your own statement. The assigned base and the base of the pull request can differ when `v1` moved. The hosted job tests the commit merged with `v1` at that time, so a later change of `v1` is not covered. A pass does not accept the work, approve it or release the assignment.

## Check a peer's return without their checkout

From trusted V1, authenticate the sender on the established private channel. Use that identity for `holder`. Keep the peer's original `observed.mts` line (`{ report, digest }`) private. The line cannot identify its sender. Independently pin the PR number, numeric author ID, exact work branch, current `v1` commit and submitted head. Use full lowercase commit IDs.

The lead agent needs permission to read this PR with the existing signed-in `gh`. Start with the [trusted review command](../../../SECURITY.md). Continue only for a complete, ordinary, open internal PR into `v1`. Use a private directory for the original desk location, delivered assignment and review output. Supply only the worker line on standard input.

```sh
umask 077
node scripts/review-pr.mjs "$pr" > "$private/review.json" &&
node components/work-claims/examples/return.mts \
  "$private/location.json" "$private/assignment.json" "$private/review.json" \
  "$holder" "$pr" "$author" "$branch" "$v1" "$head" < "$private/return.json"
```

For a later revision, refresh the pins, review and original line. Run the same command with the same desk and delivery while the assignment remains current. It reads one UTF-8 line in the worker's printed format, up to 16 MiB, through end of input. It reopens the desk, checks the review against the pins and calls [`compareReturn`](lead.mts) with fresh GitHub metadata. File pages include only `filename`, `previous_filename` and `status`. It never fetches a checkout.

Read the private JSON result. A `match` exits 0 and identifies the work and head. A `hold` exits 2 with a reason. Keep the original report and every open point.

- `remainingMs` is the time left at the last shared clock reading. After each live desk lookup the adapter checks the same clock again before a request or match. Expiry at either reading gives a hold with zero left. An invalid or backward reading gives a hold with unknown time. The lease can change after the reading.
- `digestMatch` compares the report with its attached digest. Even a delayed report can agree with its own digest. A match also requires the current assignment and independently verified metadata.
- `helpersReported` repeats the worker's statement. Check the stopped worker and checkout separately.
- `observed` covers this invocation only. It separates recorded comparisons and manual observations from expected operations with no evidence in `unknown`. Coverage is partial. The command cannot tell which steps outside it were manual. A missing count stays unknown.

### Use an authorized transport

A trusted adapter can pass the same original line, single-result review array, pins and fresh metadata reader directly. Supply the project's [authorized operation log](../../group-delivery/examples/ACTIVITY.md) and identify who triggered the comparison. The host retains any private snapshots it needs across restarts.

```ts
import { readReturn } from './return.mts'

const lead = { assignment, holder, pr, author, branch, v1, head }
const result = await readReturn({ location, lead, review, read, log, via: 'library', trigger: 'agent' }, line)
```

The [offline exercise](return.test.mts) feeds two real worker commits through separate command processes with simulated GitHub replies. A separate fixture compares the library route with a direct call for a late first return, the current return and a duplicate. Both routes make three comparisons with the same holds and matches. The direct fixture records one simulated manual check. The adapter leaves that step unobserved. Neither establishes how much manual work a live handoff takes.

### Compare an already parsed report directly

After the same authentication, independent pinning and ordinary review, an existing supervised reader can use the underlying operation. Here the desk decides liveness at lookup. The comparison clock may be independent and checks only the reading interval.

```ts
import { openDesk } from './desk.mts'
import { compareReturn } from './lead.mts'

const pins = { assignment, holder, pr, author, branch, v1, head }
const comparison = await compareReturn(pins, returned, openDesk(location), read)
```

Supply the lead's own supervised `read(path)` for fresh GitHub metadata, as in `observed.mts`. Also supply the `v1` ref and PR file pages of 100 rows. For file pages project only `filename`, `previous_filename` and `status` at the provider boundary. Never pass patches, worker paths or credentials. The [offline exercise](observed.test.mts) uses an injected reader and a disposable desk.

A `match` ties the report digest to a live, acknowledged delivery, exact revisions, the number of matching in-scope paths and a successful hosted check. The two observations around the file listing must agree. Only additions and modifications count. Missing pages, repeated paths, renames, inherited changes, open points or any uncertainty give `hold`. Keep the ordinary handoff and handle an approved base merge separately below.

The peer still reports checkout cleanliness and stopped helpers. Check both independently, confirm the worker stopped, and review the actual contents and regular file modes before accepting anything. The comparison cannot establish those facts or prevent a later change. Desk lookups record clock samples as usual. The comparison never records a return, changes the lease, releases work, approves a PR or publishes anything.

### Which merge did the job test?

If the PR base differs from the lead's pinned `v1`, `compareReturn` stops at the PR. Its `hold` names `assignedBase`, `pullBase` and `v1`. If those last two agree but the target ref moved, the hold also names `observedV1`. Keep the hold. A passing check on the submitted head alone cannot tell which merge the job checked out.

For a separate observation, the lead can call [`compareCheckout`](lead.mts) with the same original return and a trusted independent reader. The ordinary comparison never calls this reader.

```ts
import { compareCheckout } from './lead.mts'

const observation = await compareCheckout(pins, returned, openDesk(location), proposal, reader)
```

Pin the [`CandidateCheck`](../../pr-evidence-check/src/checks.ts) independently. Include the proposed merge commit and tree, current target, submitted head, original assigned base, PR, workflow, checker, policy, scope and exact run, attempt and job. The [offline exercise](observed.test.mts) shows the inputs. Keep host access outside the example.

- `reader.current()` supplies a fresh ordinary PR, target, proposed Git object and complete checks before and after the checkout read. Include `author`, `branch` and the sorted `paths` of the complete PR after checking its scope and change kinds. Return `null` for any gap.
- `reader.tested(attempt)` must independently bind the job to its actual checkout. Include conflicting readings. Worker statements, event links, logs and uploads alone are insufficient. If access or evidence is missing, leave the checkout unknown.

[PR Evidence](../../pr-evidence-check/src/checks.ts) reports `tested` only for the latest passing attempt on the exact proposal with the current target first and submitted head second. The event can name an older base. A current event with an older checkout gives `hold`. A changed proposal, superseded job, scope mismatch or expired assignment also gives `hold`. Neither result changes the handoff or authorizes a retry, release or merge.

Two historical reports had this discrepancy. The tests use synthetic revisions and a simulated reader. The prefixes below identify the original observations only.

| PR and job | Assigned | PR and event | Target and first parent | Head and second parent | Merge |
| --- | --- | --- | --- | --- | --- |
| [#10176](https://github.com/aiur-team/aiur/actions/runs/52436090119/job/162207416379) | `353a7581` | `cc85b3c6` | `6c7b7788` | `8fdb2ff3` | `834fa0b9` |
| [#10163](https://github.com/aiur-team/aiur/actions/runs/52418983820/job/162149785486) | `e4fb10cf` | `6d41ed83` | `7c52e661` | `d0d86aaa` | `bf09dde7` |

## Check an approved base update

If the return lists `committed outside the assignment` after the lead requested a base merge, the lead can check that count offline. Without an update, use the ordinary handoff above.

Use the lead's original `assignment.json`, exact work branch and independently approved newer base. Pin the returned head independently too. Both revisions must be full lowercase commit IDs. A worker, tracking ref or pull request cannot approve a base. Save the original output of `handoff.mts` or `observed.mts` as private `return.json`. Use a trusted checkout of the work branch while nobody is changing it.

```sh
node components/work-claims/examples/inherited.mts assignment.json work/42 "$approvedBase" "$head" return.json "$checkout"
```

`inherited` means that exactly one merge brought in those excess paths. The approved update must descend from the assigned base, stay outside the assignment and only add or modify regular files without changing existing modes. The merge must apply precisely those blob IDs and modes. Every other writer commit and the final comparison with the approved base must stay inside the assignment. Even a temporary edit outside the assignment that the writer later undoes gives `Hold` and exit code 2. Missing history, overlap, an uncertain checkout or a stale report also require review.

Compare the printed assignment and report digests, revisions, branch and count with your records. Keep this evidence beside the unchanged return. It omits the excess names and leaves every open point in place. The reader never fetches, switches branches, merges or changes a claim. It grants no permission to publish or release.

Run `node --test components/work-claims/examples/{desk,peer,handoff,observed,return,inherited}.test.mts` from the trusted repository. The exercises use disposable files, real Node processes and injected clock readings. They make no network requests.
