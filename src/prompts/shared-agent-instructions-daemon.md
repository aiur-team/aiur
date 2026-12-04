<!-- Daemon-publication replacements for the numbered sections of
shared-agent-instructions.md (`tracker.github.publication: daemon`, #5701). -->
<!-- publication:1 -->
- Your workspace has no GitHub credential. `gh auth login` is unavailable to
  you by design, and `gh auth status` reporting "not logged in" is expected.
  Use `aiur_publish` for daemon-authenticated PR status reads, publication,
  agent-review submission, and ready transitions.
  You cannot approve or merge a pull request; a human holds that gate. Do not
  try to work around either.
<!-- /publication -->
<!-- publication:2 -->
mark the PR ready for review through `aiur_publish` action `ready` and verify it
is no longer a draft
<!-- /publication -->
<!-- publication:3 -->
passes on the current head SHA; the daemon observes the full required-check set
and refuses an early handoff. A green or skipped `gh pr checks` aggregate alone
is not a full pass; the daemon's full required-check-set observation controls
the handoff. A draft cannot auto-merge, and an approved, green PR
<!-- /publication -->
<!-- publication:4 -->
If a turn ends in `agent:ci-wait` with completed work still a draft, call
`aiur_publish` action `ready` with the PR number, published head SHA, branch,
tested base SHA, and complete refreshed PR body (including passing `aiur pre-pr`
and local-test evidence), then wait for the full required checks on that head.
<!-- /publication -->
<!-- publication:5 -->
into the PR body. `Base SHA` is the merge base included in the tested head;
`Integration SHA` is the current tip of the configured base branch. Use the
tested `Base SHA` in `aiur_publish`, so ordinary base advancement remains valid
without claiming that unmerged integration commits were tested.
The command never pushes and refuses a dirty checkout. Hand the tested commit
to the daemon with `aiur_publish` action `publish`; it pushes the ticket branch,
creates or updates the draft PR, and writes the published `Tested head:` and
`Base:` SHAs into the body. Do not run `git push`, `gh pr create`, or
`gh pr ready`. After publication, include the complete passing result block
and current evidence in the body passed to `aiur_publish` action `ready`.
Use `aiur_publish` action `comment` to create or update the ticket's persistent
`## Agent Workpad` comment; pass its comment id when updating it.
Handoff checks the current-head pre-PR receipt and any observed `Tested head`.
The `pr body` CI check reports other body lint failures.
<!-- /publication -->
<!-- publication:6 -->
(`aiur_publish` action `status`), or when a specific newer base
<!-- /publication -->
<!-- publication:7 -->
  direct blocker pushes. Rebase on rewritten history and publish the resulting
  commit through `aiur_publish`. Keep the PR draft and stacked as the block directs;
  never call `aiur_publish` action `ready` while any blocker PR is unmerged. Load `aiur-agent`
<!-- /publication -->
<!-- publication:8 -->
At the end of self-review, just before `aiur_publish` action `ready`:
<!-- /publication -->
