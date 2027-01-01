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
| Internal work on the same desk | Run `desk.mts watch` for each live assignment. The page shows none that nobody watches, until [#10494](https://github.com/aiur-team/aiur/issues/10494) lands. The desk still refuses its files |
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
node components/donate/host.mts run "$private" --returns 2 --minutes 240
```

The first check prints nothing. The next two print the same commit, and the queue shows `pickup` with that commit as its base. Start the host **before** the donor runs `next`, and wait for its first `Published` line. Then leave it running. Nobody has to act between the two tickets.

It prints one line for each decision, without account names. It ends after two checked returns, after 240 minutes, or when you stop it, whichever comes first.

Each run also ends after as many passes as minutes, so a clock that stands still cannot extend it. Nothing starts it again by itself.

- **Planned end:** the last line is `The planned returns are checked.`
- **Stop it yourself:** press Ctrl-C. In the background, send SIGINT to the `node` process. It finishes its current step and prints `Stopped by a person.`

**Then set `mode` back to `planning` in the published queue.** The host writes nothing more, and until you do that, `next` still offers work that nobody answers.

Each pass takes these steps, at most once a minute:

1. Compare the queue, V1 and the desk. Stop if they disagree.
2. Publish what the desk already holds.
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
| Crash, restart or lost connection | Start the same command again. It continues from the desk and repeats no decision |
| Requests wait from before the start | Nothing. They are answered in the first pass. One that its donor returned in the meantime is dropped |
| Lost publish reply | Nothing. The next pass compares and publishes only a difference |
| `host.json` or `host.reader.sqlite` is lost | The comments of the last seven days are read again, and no decision is repeated. Returns from an earlier run count again, so leave out `--returns` once |
| More than 100 comments changed in one second | The run ends at the last complete position, and nothing behind it is read. Read those comments on GitHub yourself. The host goes on only when fewer than 100 of them still have that time |
| `Unreliable desk clock` | The clock is behind the latest time that any work on this desk has seen. The host decides and publishes nothing until it has caught up, and ends after ten passes. Correct the clock and do not reset the desk |
| A return was `not recorded` | Its pickup had expired or ended. It does not count as a planned return, and the files stay held. Check the draft and the donor yourself, then release |
| V1 moved | Update the checkout and the queue, then start again. Donors return and ask again |
| A claim is missing, or the desk does not know one | **Do not create a new desk.** The published claims keep the files held. Find out who changed the queue, or whether an older or second desk is in use |
| Another host uses the folder | Stop that one first |

## Limits

- It refuses to read more than about 3000 times an hour. Many open PRs make each request slower.
- Many accounts together can slow down everyone. They cannot get two writers for one file.
- A refused request is tried again after a growing wait, up to half an hour.
- Two copies of the desk on two machines cannot see each other. The host stops when the queue names a pickup that its desk does not know.
