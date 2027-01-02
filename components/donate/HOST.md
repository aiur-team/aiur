# Run the lead side of Donate

The host answers pickup requests while you do something else. It reads new comments, asks the [desk](README.md#confirm-a-pickup), and publishes the claims. It adds no rule of its own.

**It is off by default.** Only the project owner decides to switch it on. It has run against a simulated GitHub only.

## Before the start

| You need | Check |
| --- | --- |
| The machine with the one Work Claims desk | Always on for the run, with a correct clock and Node 24.2 or newer |
| The private folder | Mode 700, with the desk's `location.json` |
| A clean checkout of the current V1 commit | `git status --porcelain` prints nothing |
| A signed-in GitHub command line | It can update `handoff/v1-lead` |
| The published queue | `mode` is `pickup`, and `base` is that V1 commit. If `claims` is missing, the host adds it, and donors can read the queue after that |
| Internal work on the same desk | Nothing to announce. The host shows all of it that has a ticket. For work without one, such as a review, put a queue hold on each free ticket that needs its files |
| A quiet V1 | A merge into V1 ends the run and every pickup |

**Know what the login can do.** The code can write only the `claims` of `queue.json` on `handoff/v1-lead`. GitHub does not enforce that. A login with more rights keeps them, and `v1` needs its own branch rule.

## Run two tickets

These are the exact commands for the trial. Run them from the checkout, in this order.

```sh
private=/full/path/to/the/private/folder
git status --porcelain
git rev-parse HEAD
gh api repos/aiur-team/aiur/git/ref/heads/v1 --jq .object.sha
gh api 'repos/aiur-team/aiur/contents/docs/product-review/queue/queue.json?ref=handoff/v1-lead' \
  -H 'Accept: application/vnd.github.raw' --jq '{mode, base}'
gh api users/CONTRIBUTOR --jq .id
node components/donate/host.mts start "$private" --account ACCOUNT_NUMBER --tickets 2 --minutes 240
```

The first check prints nothing. The next two print the same commit, and the queue shows `pickup` with that commit as its base. Start the host **before** the donor runs `next`, and wait for its first `Published` line. Then leave it running. Nobody has to act between the two tickets.

It prints one line for each decision, without account names. **`start` saves the bounds of the trial in the private folder.** They hold for all of it: one contributor, two pickups, 240 minutes and 240 passes. A clock that stands still cannot extend it.

| How it ends | Last line |
| --- | --- |
| Both pickups were returned with an open draft | `Every agreed pickup has ended. 2 of 2 agreed drafts are verified.` |
| A pickup ended without one | The same with a smaller number and `The trial is incomplete.` **It is not replaced by another ticket** |
| A draft was checked, but a newer return of that pickup was not confirmed | The run goes on and tries that return again. If the time ends first, the draft does not count: `The trial is incomplete. Still without a final answer:` and the ticket. **This is no completed handoff** |
| The time or the passes are used up | `The time limit is reached.` with the number of drafts. Nothing is decided or published after that |
| You stop it with Ctrl-C, or with SIGINT to the `node` process | `Stopped by a person. The trial is still open.` |

**Continue after a stop or a crash** with the same trial. It gets no new time, pass or pickup:

```sh
node components/donate/host.mts resume "$private"
```

`resume` never creates a trial, and `start` refuses while one is open. After the end, `resume` only repeats the last line. Nothing starts the host again by itself.

**Then set `mode` back to `planning` in the published queue.** The host writes nothing more, and until you do that, `next` still offers work that nobody answers.

Each pass takes these steps, at most once a minute:

1. Compare the queue, V1 and the desk. Stop if they disagree.
2. Publish what the desk already holds. Stop if work without a ticket holds files of a free ticket, because the page cannot show that.
3. Read new comments with [Repo Events](../repository-mirror/sweep.ts), which keeps the position. Only an exact, unedited request or return line counts. Its text is never kept, run or logged.
4. Ask the desk about a few of them, returns first. Each ticket gets a turn before any gets a second, and one account gets at most two.
5. Publish again if something changed.

An unchanged pass writes nothing. The queue does not show whether the host runs. **A donor recognizes a stopped host from a request without an answer.** Showing it would need a wider approval from the owner, because the host may write only the claims.

## Files stay held

**A checked return is not a review.** It shows that the draft belongs to the donor, has the named head and changes exactly the assigned files. It does not show that the donor’s own checks or the tests passed.

A checked return frees the donor for the next independent ticket. It does not free the files. **Nothing on GitHub can show that a donor stopped,** so the host never releases. Check it yourself, then use `desk.mts release`. Time, silence and a closed PR free nothing.

## If it stops

| What happened | What to do |
| --- | --- |
| Crash, restart or lost connection | Use `resume`. It continues from the desk and repeats no decision |
| Requests wait from before the start | Nothing. They are answered in the first pass. One that its donor returned in the meantime is dropped |
| Lost publish reply | Nothing. The next pass compares and publishes only a difference |
| `host.json` or `host.reader.sqlite` is lost | The comments of the last seven days are read again, and no decision is repeated. |
| More than 100 comments changed in one second | The run ends at the last complete position, and nothing behind it is read. Read those comments on GitHub yourself. The host goes on only when fewer than 100 of them still have that time |
| `Unreliable desk clock` | The clock is behind the latest time that any work on this desk has seen. The host decides and publishes nothing until it has caught up, and ends after ten passes. Correct the clock and do not reset the desk |
| `host.trial.json` is lost | `resume` refuses. Do not use `start` to go on, because that is a new trial. The desk and the page show what was confirmed |
| The time ended after a decision, before the page was updated | The desk holds the files and the page does not show it. Publish `desk.mts claims` yourself |
| `Its pull request does not exist` | The line names a wrong number and is tried again with a growing wait. The donor can delete the wrong comment or post a correct newer return |
| A return was `not recorded` | Its pickup had expired or ended. It counts as a pickup without a draft, and the files stay held. Check the draft and the donor yourself, then release |
| `Work without a ticket holds files of` a ticket | Put a queue hold on that ticket, or wait until the work has ended. Then `resume`. `desk.mts claims` names the files |
| V1 moved | The trial needs a quiet V1. To go on, update the checkout and the queue, then `resume`. Donors return and ask again, and that is a new pickup |
| A claim is missing, or the desk does not know one | **Do not create a new desk.** The published claims keep the files held. Find out who changed the queue, or whether an older or second desk is in use |
| Another host uses the folder | Stop that one first |

## Answers after a landing, in an offline replay only

`start` and `resume` need a quiet V1, and they have no option for this. A test can call `run` with `answers: true`. That is the lead's choice and no donor's agreement. Somebody first updates the queue page and the host's checkout to the new V1 commit, each by its own step. The host then asks the [Scheduler](../group-scheduler/examples/continuation.mts) through the desk about each confirmed pickup from an earlier commit, and publishes that answer in the public name of the claim.

| What the lead finds | The page |
| --- | --- |
| Nothing that reaches the work | `allowed` for this V1 commit. The donor's checkout still has to agree |
| A change that reaches the work, or a new prerequisite | `fresh` |
| A real hold, such as a return that waits for the desk | `hold` |
| Something cannot be read | The name stays as it is. An `allowed` for this same commit becomes `hold` |
| The expiry, the files, their order or another field of a published claim differ from the desk, or the same claim is there under two names | Nothing is asked or written, and the run stops with `A published claim differs from the desk.` This does not say how the difference arose. Compare both, correct the page to the desk's claim, then run the replay again |
| The page, V1, the checkout or the desk changed during the question, also if it changed back | Nothing is written. If V1 is still another commit, the run stops. Otherwise the next pass asks again |

The ticket, files, generation, packet and expiry of the claim stay, and so do the desk and the bounds of the trial. An answer names one V1 commit, so it means nothing after the next landing. The donor commands do not use these answers yet. They stop after a landing, as before.

**An earlier `allowed` stays for as long as the host cannot write.** That happens after the run has ended or stopped for any reason, while GitHub or the desk cannot be read, or while the page or the desk changes during every question. It counts only for that one V1 commit and ends when the pickup expires. Live use would need the owner's own decision about this.

If the page changes during every question, the host stops after ten failed passes. Until then it reads no new request or return, because publishing comes first. Claims are always written in the order of their tickets, so another order on the page alone causes one write.

A pass that has used up its reads cannot ask any more. Its last publication turns each `allowed` into `hold`, and the next pass asks again. In a busy trial donors can wait because of that.

## Limits

- It refuses to read more than about 3000 times an hour. Many open PRs make each request slower.
- Many accounts together can slow down everyone. They cannot get two writers for one file.
- A refused request is tried again after a growing wait, up to half an hour. `blocked` means that other work holds its files. `refresh queue` means that no ticket can start now, that another one comes first for this donor, or that the page or the desk changed during the check. Waiting is enough. If only the order changed, `next` tells the donor to keep the request and look again, because the page may not show a confirmed pickup yet. After an hour without an answer the donor returns it. If the page was old for that whole hour, this also gives up a confirmed pickup.
- A request waits while its ticket has 100 or more comments since then, because the desk cannot rule out that its donor took it back. On such a ticket the donor’s own `return --post` posts nothing either. It prints the line, and the donor posts it by hand.
- Two copies of the desk on two machines cannot see each other. The host stops when the queue names a pickup that its desk does not know.
