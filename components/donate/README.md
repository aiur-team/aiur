# Donate

Lend your agent’s spare tokens to a project you choose. The project sets the scope. Set limits once. Your agent can open draft PRs and respond to feedback within those limits.

| Donor | Project owner |
| --- | --- |
| Choose a reserve, cap and [reset schedule](USAGE.md). | [Describe each queued ticket](#describe-a-ticket) with one bounded result and its exact files. |
| Use your own local subscription and GitHub login. | Choose model families in [project policy](project.json). Name the PR that delivered each prerequisite. |
| See the [queued work](https://github.com/aiur-team/aiur/issues?q=is%3Aissue%20is%3Aopen%20label%3Adonate%3Aopen). Run [`next`](#approved-files) to learn which ticket your agent can ask for. No assignment needed. | Set `donate:open` and one `priority:N`. Lower numbers go first. The [Build Queue](https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/README.md) ranks every open ticket and breaks ties. |
| Authorize recurring work, draft PRs and the public pickup request and return at setup. Choose whether to post model-only start notes. | Remove the label to pause. Resolve blockers and overlapping work before reopening. |
| Your agent checks each diff, shares draft fork PRs and [checks feedback](SKILL.md#offer-a-draft-and-respond). | Treat every incoming change as untrusted. [Review the current revision](../../SECURITY.md). Only the human owner may authorize merging. |

Once you have agreed to a setup, your agent [works on without asking again](SKILL.md#work-without-asking-again) inside it. It stops at your limits, at the end of the agreed time or when you say so.

**[Start with the agent instructions](SKILL.md)**. This reference helper is scoped to `aiur-team/aiur`. It uses Node 24, Git, GitHub CLI and your official local model client. No package install, account sharing or background service. No downloadable contributions.

## Approved files

Use a fresh `v1` checkout. Run `node components/donate/donate.mjs next`. Every ticket in the Build Queue takes the same path, including follow-ups and new ones. Its queue entry names the exact files. A change in rank alone never adds a file.

- **Code** names the source file and its test.
- **Test, guide or fixture** names just that file. Report an example and a counterexample in the PR. Never load a submitted skill during review.

Every path must be a regular file. Use offline examples and disposable fixtures. No launches of real workers, paid trials, live integrations, registry publication or changes to other files. The Runner pilot remains held.

An offer can be open while waiting on another ticket. After human review and landing, confirm the prerequisite is complete on GitHub and record its merged `v1` PR number in the queue entry. For an original ticket, `accepted` in [project policy](project.json) covers the prerequisites of its packet. The helper checks the PR, the issue and the live blockers. An open draft never qualifies. Recheck `next` before starting.

**One writer at a time.** `next` follows the [published queue](https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/README.md), and `list` shows why each other ticket waits. `request` asks for one ticket, and `start` works only after the lead's desk confirmed this exact checkout. While the queue is in planning mode, nothing can be picked up. A new V1 commit ends a pickup. Return it and ask again.

## Describe a ticket

Each ticket in the published `queue.json` needs an entry in `donations`. A missing or unreadable field holds that ticket only. The reasons are read again on every command, so a ticket becomes free with the next queue update.

```json
{"10413": {"offered": true, "holds": [], "title": "Exact GitHub title", "outcome": "One bounded result",
  "files": ["components/group-tickets/examples/result.md"], "needs": {"10380": 10448}, "ownerAction": "Decide on the release"}}
```

- `files` lists every file that the draft must change, and nothing else. Only component files can be named. Donate and Work Claims, agent rules, package manifests and lock files, CI and repository scripts always wait for the owner. Example guides in Donate and Work Claims can be named. An original ticket also keeps the files of its reviewed packet. Only such a packet can open a `SKILL.md`.
- `needs` maps each completed prerequisite to the V1 PR that delivered it. Use `{}` if there is none. Open ones belong in `dependencies`.
- An open V1 pull request holds the ticket that it works on and every ticket that may not run beside that one. Its branch (`donate/N`, `aiur/N-…`), its title (`#N`) or a linking word in its text shows this, such as “Refs #N”, “Advances #N”, “Part 2 of #N” or “Closes #N”, also before a list of tickets. “Follow-up to #N” and other mentions as background hold nothing. Changed files always count.
- `holds` lists visible reasons to wait, for example an operator's ticket. A `hold` or `agent:blocked` label on GitHub also stops a ticket at once.
- `ownerAction` is optional. It names the step of mixed work that stays with the owner.

Do not change the title, outcome or files of a ticket while someone works on it. That ends their pickup.

## Confirm a pickup

For the lead, on the machine with the one [Work Claims desk](../work-claims/examples/README.md). Keep a private folder (mode 700) with the desk's `location.json`. Use a clean trusted V1 checkout. These commands only read GitHub.

```sh
desk=components/donate/desk.mts
node "$desk" take "$private" COMMENT_NUMBER 72
node "$desk" claims "$private"
node "$desk" handback "$private" COMMENT_NUMBER
node "$desk" release "$private" PICKUP --stopped --checked
```

1. `take` reads one request with its author from GitHub, checks the ticket, queue and scope again, then reserves for the given hours. It asks the [Scheduler](../group-scheduler/examples/README.md) for this donor's next ticket with the desk's current claims. Repeat it after a lost reply. A confirmed request keeps its first answer.

   | Answer | Meaning |
   | --- | --- |
   | `confirmed` | The donor may start once you publish the claims. |
   | `refresh queue` | Another ticket comes first for this donor now, or none can start. Nothing is reserved. Keep the request and decide again after the order changes. |
   | `withdrawn` | The donor returned this request on its ticket before you decided. Nothing is reserved. |
   | `blocked` | Other work on this desk holds the ticket or a file. Nothing is decided. Keep the request and decide again after its release. |
   | `lost`, `conflict` | Final for this request. The desk refused it, for example because internal work did not use the shared lock. |
   | `ended` | This pickup was confirmed and has ended. |

   A message that starts with “Hold.” decides nothing either. Repeat it until you get an answer, unless V1 has moved. The donor cannot see a request that you drop.

   One account works on one ticket and can have at most three that are not released. The commands take turns on the private folder, also after a crash. Internal work that reserves on this desk uses the same lock, `exclusive` of `openLead`.
2. Put the output of `claims` in the `claims` field of the published `queue.json` after every change. Keep that file's `base` at the current V1 commit. Expired and returned pickups stay listed without a usable name. `claims` reads all unresolved tickets from the desk, also internal ones. Nobody has to announce them. Work without a ticket number is not on the page, but `take` respects its files. `claims` then names them on standard error. Put a queue hold on each ticket that needs one. Otherwise every donor is sent to a ticket that you cannot confirm.
3. `handback` checks the donor's return against the ticket and the exact files of their PR, and records it. The answer names `pr` only for a draft that it checked. If the PR changes later, record a new return. Check yourself that they stopped and where their edits are, then `release`. An open PR keeps its files. Add `--revise` only so that its author can ask again. If a donor never returns, [reconcile at the desk](../work-claims/examples/README.md).

Keep exactly one desk. A second one, or a copied record from a donor's Git folder, would allow two writers. The desk cannot stop a donor's editor or a push to their fork.

**What it checks.** Start with `node components/donate/donate.mjs next`. It names one candidate and the next command, or one reason and what to do: pickup pending, nothing eligible, everything taken, an old checkout or queue, or a failed check. `list` shows the whole queue and every reason to wait. `models` reads the public catalogs. `model` checks recent local session metadata and login with consent. The helper refuses an outdated or unknown model. [Provider evidence](PROVIDERS.md).

**Your schedule.** Start in the last three days by default or set [your own schedule](USAGE.md#choose-your-schedule), including the full week. Your remaining allowance, reserve and cap determine when to pause. Recheck them before continuing.

**What you control.** Your provider counts the first prompt. The helper cannot meter or interrupt an independent turn. Stop at preview if you need a guaranteed reserve. Revoke the standing instructions in your agent settings. End the current session with `node components/donate/donate.mjs stop` and stop your client. Public comments and PRs remain visible.

[Component design](../../docs/spec/volunteer-agents.md) | [Research](../../docs/research/2026-12-17-volunteer-agents/README.md)
